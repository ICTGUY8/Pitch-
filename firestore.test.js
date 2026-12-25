const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { serverTimestamp } = require("firebase/firestore");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const OWNER_UID = "owner_ictguy_1";
const OWNER_EMAIL = "ictguy2406@gmail.com";
const OTHER_UID = "visitor_bob_456";

const [emulatorHost, emulatorPortStr] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

function ownerDb() {
  return testEnv
    .authenticatedContext(OWNER_UID, {
      email: OWNER_EMAIL,
      email_verified: true,
    })
    .firestore();
}

function unverifiedOwnerSpoofDb() {
  return testEnv
    .authenticatedContext(OTHER_UID, {
      email: OWNER_EMAIL,
      email_verified: false,
    })
    .firestore();
}

function randomUserDb() {
  return testEnv
    .authenticatedContext(OTHER_UID, {
      email: "bob@example.com",
      email_verified: true,
    })
    .firestore();
}

function buildValidPrediction(overrides = {}) {
  const nowIso = "2026-12-25T12:00:00.000Z";
  return {
    id: "pred_1",
    fixtureId: "fix_1",
    homeTeam: "Arsenal",
    awayTeam: "Chelsea",
    competition: "Premier League",
    kickoffIso: "2026-12-25T16:30:00.000Z",
    matchDateUtc3: "2026-12-25",
    market: "OVER_2_5",
    over25Probability: 0.64,
    bttsProbability: 0.6,
    selectedProbability: 0.64,
    expectedHomeGoals: 1.75,
    expectedAwayGoals: 1.45,
    expectedTotalGoals: 3.2,
    decimalOdds: 1.82,
    hasLiveBookmakerOdds: true,
    edgeValue: 0.09,
    confidenceScore: 0.84,
    modelVersion: "v3.3-auto",
    dataSource: "Matchday Data",
    shortReason: "High expected tempo in Premier League clash.",
    h2hSummary: "4 of last 5 went over 2.5 goals.",
    homeForm: "WWWDW",
    awayForm: "WDWLW",
    agentVerdictSummary: "Unanimous goal-line support.",
    supportingEvidence: "High shot volume",
    contradictoryEvidence: "Strong keeper form",
    supportingClaims: [{ claim: "Both average >1.5 goals", source: "Standings" }],
    contradictingClaims: [{ claim: "Midweek fatigue", source: "Schedule" }],
    criticPasses: 8,
    criticCount: 10,
    verificationStatus: "VERIFIED",
    settlementStatus: "PENDING",
    actualHomeGoals: null,
    actualAwayGoals: null,
    homeCrestUrl: null,
    awayCrestUrl: null,
    publishedBeforeKickoff: true,
    publishedAtIso: nowIso,
    wasRetroactiveReplay: false,
    appliedThreshold: 0.52,
    thresholdMargin: 0.12,
    isAboveThreshold: true,
    statsBasis: "LEAGUE_PRIOR_WITH_NEWS",
    competitionTier: 1,
    ownerUid: OWNER_UID,
    syncedAt: serverTimestamp(),
    createdAt: nowIso,
    updatedAt: nowIso,
    ...overrides,
  };
}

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

test("Public visitors can read public collections but cannot write public or read private collections", async () => {
  const owner = ownerDb();
  await assertSucceeds(owner.collection("public_predictions").doc("pred_1").set(buildValidPrediction()));

  const unauth = testEnv.unauthenticatedContext().firestore();
  await assertSucceeds(unauth.collection("public_predictions").doc("pred_1").get());
  await assertSucceeds(unauth.collection("public_predictions").get());
  await assertSucceeds(unauth.collection("public_metadata").get());
  await assertSucceeds(unauth.collection("test").doc("connection").get());

  await assertFails(unauth.collection("public_predictions").doc("pred_2").set(buildValidPrediction({ id: "pred_2" })));
  await assertFails(unauth.collection("owner_vault").doc("current").get());
  await assertFails(unauth.collection("post_mortem_memory").doc("current").get());
  await assertFails(unauth.collection("admin_settings").doc("current").get());
  await assertFails(unauth.collection("admin_providers").doc("openrouter").get());
  await assertFails(unauth.collection("admin_quotas").doc("daily").get());
});

test("Verified owner can sync active public & private collections including LEAGUE_PRIOR_WITH_NEWS and NONE bases", async () => {
  const owner = ownerDb();
  const nowIso = "2026-12-25T12:00:00.000Z";

  await assertSucceeds(owner.collection("public_predictions").doc("pred_1").set(buildValidPrediction({ statsBasis: "LEAGUE_PRIOR_WITH_NEWS" })));
  await assertSucceeds(owner.collection("public_predictions").doc("pred_2").set(buildValidPrediction({ id: "pred_2", statsBasis: "NONE" })));

  await assertSucceeds(
    owner.collection("public_card_predictions").doc("card_1").set({
      id: "card_1",
      fixtureId: "fix_1",
      homeTeam: "Arsenal",
      awayTeam: "Chelsea",
      competition: "Premier League",
      kickoffIso: "2026-12-25T16:30:00.000Z",
      matchDateUtc3: "2026-12-25",
      playerName: "Declan Rice",
      playerTeam: "Arsenal",
      position: "Midfielder",
      confirmedStarter: true,
      lineupStatus: "CONFIRMED",
      bookingAngle: "Declan Rice (Midfielder, confirmed starter) enters Arsenal vs Chelsea carrying 6 yellow cards.",
      bookingProbability: 0.58,
      verificationStatus: "VERIFIED",
      settlementStatus: "PENDING",
      ownerUid: OWNER_UID,
      syncedAt: serverTimestamp(),
      createdAt: nowIso,
      updatedAt: nowIso,
    })
  );

  await assertSucceeds(
    owner.collection("public_attacker_predictions").doc("att_1").set({
      id: "att_1",
      fixtureId: "fix_1",
      homeTeam: "Arsenal",
      awayTeam: "Chelsea",
      competition: "Premier League",
      kickoffIso: "2026-12-25T16:30:00.000Z",
      matchDateUtc3: "2026-12-25",
      playerName: "Bukayo Saka",
      playerTeam: "Arsenal",
      position: "Winger",
      marketType: "SCORE_OR_ASSIST",
      confirmedStarter: true,
      lineupStatus: "CONFIRMED",
      flairAngle: "Leads team shot-creating actions and penalty duty.",
      verificationStatus: "VERIFIED",
      settlementStatus: "PENDING",
      ownerUid: OWNER_UID,
      syncedAt: serverTimestamp(),
      createdAt: nowIso,
      updatedAt: nowIso,
    })
  );

  await assertSucceeds(
    owner.collection("public_combinations").doc("special_2_1").set({
      id: "special_2_1",
      targetGroup: "2",
      combinationKind: "SPECIAL",
      rangeGroup: "Special 2x",
      combinedOdds: 2.15,
      jointProbability: 0.49,
      riskRating: "LOW",
      verificationStatus: "VERIFIED",
      settlementStatus: "PENDING",
      selectionCount: 1,
      selections: [{ predictionId: "pred_1", fixtureId: "fix_1", market: "OVER_2_5", decimalOdds: 1.82 }],
      ownerUid: OWNER_UID,
      syncedAt: serverTimestamp(),
      createdAt: nowIso,
      updatedAt: nowIso,
    })
  );

  await assertSucceeds(
    owner.collection("owner_vault").doc("current").set({
      version: 1,
      alg: "aes-256-gcm",
      kdf: "scrypt",
      salt: "abc123",
      iv: "iv123",
      tag: "tag123",
      ct: "ciphertext",
      providerCount: 4,
      customProviderCount: 0,
      updatedAt: nowIso,
      ownerUid: OWNER_UID,
      syncedAt: serverTimestamp(),
    })
  );

  await assertSucceeds(
    owner.collection("post_mortem_memory").doc("current").set({
      version: 1,
      memoryJson: JSON.stringify({ lessons: [] }),
      thresholdsJson: JSON.stringify({ over25Threshold: 0.54 }),
      lessonCount: 0,
      analyzedCount: 0,
      updatedAt: nowIso,
      ownerUid: OWNER_UID,
      syncedAt: serverTimestamp(),
    })
  );
});

test("Email spoofs, invalid statsBasis, ghost fields, and admin collections are rejected", async () => {
  const unverified = unverifiedOwnerSpoofDb();
  const randomUser = randomUserDb();
  const owner = ownerDb();

  await assertFails(unverified.collection("public_predictions").doc("pred_1").set(buildValidPrediction({ ownerUid: OTHER_UID })));
  await assertFails(randomUser.collection("public_predictions").doc("pred_1").set(buildValidPrediction({ ownerUid: OTHER_UID })));
  await assertFails(randomUser.collection("owner_vault").doc("current").get());

  // Invalid statsBasis rejected
  await assertFails(
    owner.collection("public_predictions").doc("pred_bad_basis").set(
      buildValidPrediction({ id: "pred_bad_basis", statsBasis: "FABRICATED_BASIS" })
    )
  );

  // Ghost field rejected
  await assertFails(
    owner.collection("public_predictions").doc("pred_ghost").set(
      buildValidPrediction({ id: "pred_ghost", rogueField: "nope" })
    )
  );

  // Private admin collections remain locked even to verified owner via client SDK
  await assertFails(owner.collection("admin_settings").doc("current").get());
  await assertFails(owner.collection("admin_providers").doc("openrouter").set({ locked: true }));
  await assertFails(owner.collection("admin_quotas").doc("daily").set({ locked: true }));
});
