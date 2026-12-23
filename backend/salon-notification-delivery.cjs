const { createHash } = require('node:crypto');

// Reserve each booking event before calling an external provider. In particular,
// a WhatsApp timeout must never trigger a blind retry of an accepted message.
function createSalonNotificationDelivery({ database, background, now = () => new Date() }) {
  return {
    async run(booking, event, channel, send) {
      const key = createHash('sha256').update(JSON.stringify([
        booking.id, event, channel, booking.date, booking.startTime,
      ])).digest('hex');
      const db = await database();
      const ref = db.collection('ae_salon_booking_deliveries').doc(key);
      const claimed = await db.runTransaction(async tx => {
        const existing = await tx.get(ref);
        if (existing.exists) return false;
        tx.set(ref, {
          bookingId: booking.id, merchantId: booking.merchantId,
          event, channel, date: booking.date, startTime: booking.startTime,
          status: 'reserved', createdAt: now().toISOString(),
        });
        return true;
      });
      if (!claimed) return { duplicate: true, sent: false };
      let result;
      try {
        result = await send();
      } catch {
        result = { sent: false, unconfirmed: true, error: 'Notification outcome could not be confirmed.' };
      }
      const accepted = channel === 'merchant_push' ? Number(result?.accepted || 0) > 0 : result?.sent === true;
      const status = accepted ? 'accepted' : result?.unconfirmed ? 'unconfirmed' : result?.skipped ? 'skipped' : 'failed';
      await ref.set({
        status, finishedAt: now().toISOString(),
        ...(channel === 'merchant_push' ? { counts: result || {} } : {
          logId: result?.logId || null, metaMessageId: result?.messageId || null,
          errorCode: result?.errorCode || null,
          error: String(result?.error || '').slice(0, 500),
        }),
      }, { merge: true });
      return { ...result, accepted };
    },
    queue(task) {
      const protectedTask = () => Promise.resolve().then(task).catch(error => {
        console.warn('Salon notification processing failed:', error.message);
      });
      if (background) background(protectedTask);
      else return protectedTask();
    },
  };
}

function salonWhatsAppTimeout(value) {
  const ms = Number(value);
  return Math.min(45000, Math.max(30000, Number.isFinite(ms) ? ms : 30000));
}

function salonCallbackLogId(item) {
  const match = /^ae_salon:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(item?.biz_opaque_callback_data || '');
  return match?.[1] || null;
}

module.exports = { createSalonNotificationDelivery, salonWhatsAppTimeout, salonCallbackLogId };
