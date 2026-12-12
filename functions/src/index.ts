import { onSchedule } from 'firebase-functions/v2/scheduler';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

initializeApp();

/**
 * Daily 00:00 UTC+3 scheduled Cloud Function deliverable.
 * UTC+3 00:00 corresponds to 21:00 UTC (using Etc/GMT-3 or Africa/Kampala timezone).
 * Fetches fixtures, runs Dixon-Coles scoring + 12-agent shortlist verification,
 * builds 3/5/10/20 target odds combinations, and publishes read-only documents to Firestore.
 */
export const pitchiqDailyMidnightRun = onSchedule(
  {
    schedule: '0 0 * * *',
    timeZone: 'Africa/Kampala', // UTC+3
    memory: '512MiB',
    timeoutSeconds: 300,
  },
  async () => {
    const db = getFirestore();
    const backendUrl = process.env.PITCHIQ_PIPELINE_WEBHOOK_URL;
    const adminPasscode = process.env.ADMIN_PASSCODE;

    if (backendUrl && adminPasscode) {
      await fetch(`${backendUrl.replace(/\/+$/, '')}/api/cron/midnight-run`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-passcode': adminPasscode,
        },
      });
    } else {
      await db.collection('public_metadata').doc('schedule_heartbeat').set(
        {
          lastScheduledUtc3Trigger: new Date().toISOString(),
          schedule: '00:00 UTC+3',
        },
        { merge: true }
      );
    }
  }
);
