export const databaseId = "ai-studio-android-jogaient-4347065c-eb56-4777-9481-9f67ad97685d";

export function validId(id) {
  return typeof id === "string" && !!id.trim() && !id.includes("/") &&
    id !== "." && id !== ".." && !/^__.*__$/.test(id) && Buffer.byteLength(id) <= 1500;
}

async function getTokensForUsers(db, uids) {
  const uniqueUids = [...new Set(uids.filter(Boolean))];
  const refs = [];
  for (const uid of uniqueUids) {
    const snap = await db.collection(`users/${uid}/fcmTokens`).get();
    snap.forEach((doc) => {
      const token = doc.data()?.token;
      if (typeof token === "string" && token.length >= 20 && token.length <= 4096) {
        refs.push({ token, ref: doc.ref, updateTime: doc.updateTime });
      }
    });
  }
  return refs;
}

async function getActiveAdminUids(db) {
  const snap = await db
    .collection("users")
    .where("role", "==", "admin")
    .where("active", "==", true)
    .get();
  return snap.docs
    .filter((doc) => doc.data()?.deleted !== true)
    .map((doc) => doc.id);
}

async function isCallerAuthorizedForNotification(db, callerUid, callerRole, notif) {
  if (callerRole === "admin" && notif.type === "assigned") {
    return true;
  }
  if (notif.type === "status_change" && notif.recipientRole === "admin" && validId(notif.orderId)) {
    if (callerRole === "admin") return true;
    const orderSnap = await db.doc(`orders/${notif.orderId}`).get();
    if (!orderSnap.exists) return false;
    const order = orderSnap.data() || {};
    const assignedUids = Array.isArray(order.assignedUids) ? order.assignedUids : [];
    return order.assignedTo === callerUid || assignedUids.includes(callerUid);
  }
  return false;
}

async function dispatchSingleNotification(db, messaging, notifId, callerUid, callerRole) {
  const notifSnap = await db.doc(`notifications/${notifId}`).get();
  if (!notifSnap.exists) {
    return { notifId, skipped: true, reason: "not_found" };
  }
  const notif = notifSnap.data() || {};
  const allowed = await isCallerAuthorizedForNotification(db, callerUid, callerRole, notif);
  if (!allowed) {
    return { notifId, skipped: true, reason: "forbidden" };
  }

  let recipientUids = notif.type === "status_change"
    ? await getActiveAdminUids(db)
    : [notif.recipientUid];
  recipientUids = recipientUids.filter(uid => validId(uid) && uid !== callerUid);
  if (recipientUids.length === 0) {
    return { notifId, sent: 0, reason: "no_recipients" };
  }

  const tokenEntries = await getTokensForUsers(db, recipientUids);
  if (tokenEntries.length === 0) {
    return { notifId, sent: 0, reason: "no_tokens" };
  }

  const payloadData = {
    notifId: String(notifId),
    title: String(notif.title || "Jogai Enterprise"),
    message: String(notif.message || ""),
    orderId: String(notif.orderId || ""),
    orderNo: String(notif.orderNo || 0),
    type: String(notif.type || "assigned"),
  };

  const tokens = [...new Set(tokenEntries.map(e => e.token))];
  const result = { notifId, sent: 0, failed: 0, cleaned: 0 };
  for (let i = 0; i < tokens.length; i += 500) {
    const batch = tokens.slice(i, i + 500);
    const response = await messaging.sendEachForMulticast({
      tokens: batch,
      data: payloadData,
      android: { priority: "high", ttl: 86400 * 1000 },
    });
    result.sent += response.successCount;
    result.failed += response.failureCount;
    const invalid = new Set();
    response.responses.forEach((r, index) => {
      if (["messaging/registration-token-not-registered", "messaging/invalid-registration-token"].includes(r.error?.code)) {
        invalid.add(batch[index]);
      }
    });
    const deletes = tokenEntries.filter(e => invalid.has(e.token))
      .map(e => e.ref.delete({ lastUpdateTime: e.updateTime }));
    const removed = await Promise.allSettled(deletes);
    result.cleaned += removed.filter(r => r.status === "fulfilled").length;
  }
  return result;
}

export async function dispatch(db, messaging, uid, ids) {
  const [user, staff] = await Promise.all([
    db.doc("users/" + uid).get(), db.doc("staff/" + uid).get()
  ]);
  const active = doc => doc.data()?.active === true && doc.data()?.deleted !== true;
  if (!active(user) || !active(staff)) return null;
  const results = [];
  for (const id of ids) {
    results.push(await dispatchSingleNotification(db, messaging, id, uid, user.data().role));
  }
  return { ok: true, results };
}
