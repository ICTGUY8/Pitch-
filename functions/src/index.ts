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
    schedule: '5 0 * * *',
    timeZone: 'Africa/Kampala', // 00:05 UTC+3
    memory: '512MiB',
    timeoutSeconds: 300,
  },
  async () => {
    const db = getFirestore('ai-studio-pitch-11027f33-7ad3-4bfa-8988-67ef1afa3ad6');
    const backendUrl = process.env.PITCHIQ_PIPELINE_WEBHOOK_URL?.trim();
    const cronSecret = process.env.CRON_SECRET?.trim();

    if (backendUrl && cronSecret) {
      const resp = await fetch(`${backendUrl.replace(/\/+$/, '')}/api/cron/midnight-run`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-cron-secret': cronSecret,
        },
        signal: AbortSignal.timeout(240_000),
      });
      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        throw new Error(`Midnight cron webhook failed (${resp.status}): ${body.slice(0, 160)}`);
      }
    } else {
      await db.collection('public_metadata').doc('schedule_heartbeat').set(
        {
          lastScheduledUtc3Trigger: new Date().toISOString(),
          schedule: '00:05 UTC+3',
        },
        { merge: true }
      );
    }
  }
);
