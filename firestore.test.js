const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ALICE_UID = "alice_123";
const BOB_UID = "bob_456";

const [emulatorHost, emulatorPortStr] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (testEnv) {
    await testEnv.clearFirestore();
  }
});

test("Unauthenticated user cannot read or write predictions or workspaces", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  await assertFails(unauthDb.collection("users").doc(ALICE_UID).get());
  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("predictions").get());
  await assertFails(
    unauthDb.collection("users").doc(ALICE_UID).collection("providers").doc("openrouter").set({
      providerType: "OPENROUTER",
      name: "OpenRouter",
      endpoint: "https://openrouter.ai/api/v1",
      enabled: true,
      priority: 1,
      maskedKeyHint: "unconfigured",
      status: "MISSING_KEY",
      lastLatencyMs: 0,
      failureCount: 0,
      createdAt: new Date(Date.now() - 1000),
      updatedAt: new Date(Date.now() - 1000),
    })
  );
});

test("Owner can create and update workspace, and create immutable predictions that cannot be deleted", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const now = new Date(Date.now() - 2000);

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).set({
      userId: ALICE_UID,
      displayName: "Admin",
      email: "admin@example.com",
      role: "ADMIN",
      operatingMode: "AUTONOMOUS",
      timezone: "Africa/Kampala",
      over25Threshold: 0.58,
      bttsThreshold: 0.56,
      dailyCombinationTarget: 20,
      minOdds: 3.0,
      maxOdds: 20.0,
      automationActive: true,
      darkTheme: true,
      activeModelVersion: "poisson-dc-v1.0",
      createdAt: now,
      updatedAt: now,
    })
  );

  // Prediction create succeeds without @DocumentId id field
  const predRef = aliceDb.collection("users").doc(ALICE_UID).collection("predictions").doc("pred_1");
  await assertSucceeds(
    predRef.set({
      fixtureId: "fix_1",
      homeTeam: "Arsenal",
      awayTeam: "Liverpool",
      competition: "Premier League",
      kickoffIso: "2026-12-10T18:00:00Z",
      market: "OVER_2_5",
      over25Probability: 0.64,
      bttsProbability: 0.61,
      selectedProbability: 0.64,
      expectedHomeGoals: 1.72,
      expectedAwayGoals: 1.48,
      expectedTotalGoals: 3.2,
      decimalOdds: 1.75,
      edgeValue: 0.12,
      confidenceScore: 0.84,
      modelVersion: "poisson-dc-v1.0",
      dataSource: "football-data.org",
      supportingEvidence: "High xG both sides",
      contradictoryEvidence: "Strong home defense",
      verificationStatus: "VERIFIED",
      settlementStatus: "PENDING",
      createdAt: now,
      updatedAt: now,
    })
  );

  // Settle prediction to LOST succeeds
  await assertSucceeds(
    predRef.update({
      settlementStatus: "LOST",
      actualHomeGoals: 1,
      actualAwayGoals: 1,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Deleting losing prediction is forbidden
  await assertFails(predRef.delete());

  // Re-settling terminal prediction is forbidden
  await assertFails(
    predRef.update({
      settlementStatus: "WON",
      updatedAt: new Date(Date.now() - 200),
    })
  );
});

test("Cross-user access and ghost fields are rejected", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const now = new Date(Date.now() - 2000);

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("providers").doc("openrouter").set({
      providerType: "OPENROUTER",
      name: "OpenRouter",
      endpoint: "https://openrouter.ai/api/v1",
      enabled: true,
      priority: 1,
      maskedKeyHint: "unconfigured",
      status: "UNTESTED",
      lastLatencyMs: 0,
      failureCount: 0,
      createdAt: now,
      updatedAt: now,
    })
  );

  // Bob cannot read Alice's providers
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("providers").get());

  // Ghost field id is rejected
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("providers").doc("groq").set({
      id: "groq",
      providerType: "GROQ",
      name: "Groq",
      endpoint: "https://api.groq.com/openai/v1",
      enabled: true,
      priority: 2,
      maskedKeyHint: "unconfigured",
      status: "MISSING_KEY",
      lastLatencyMs: 0,
      failureCount: 0,
      createdAt: now,
      updatedAt: now,
    })
  );
});
