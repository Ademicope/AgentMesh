import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { Account, Keypair, type Horizon, type Transaction } from "@stellar/stellar-sdk";
import { verifyAuditArtifact } from "./audit";
import { sanitizeTaskId, StellarTestnetClient } from "./client";

test("sanitizeTaskId normalizes task identifiers for Stellar data keys", () => {
  assert.equal(sanitizeTaskId("Meridian-Smoke_01"), "meridiansmok");
});

test("sanitizeTaskId enforces the twelve-character audit-key budget", () => {
  assert.equal(sanitizeTaskId("abcdefghijklmnop"), "abcdefghijkl");
});

test("sanitizeTaskId falls back when no safe characters remain", () => {
  assert.equal(sanitizeTaskId("---___!!!"), "task");
});

test("the submitted transaction carries the digest of the exported bytes", async () => {
  const signer = Keypair.random();
  let submitted: Transaction | undefined;
  const client = new StellarTestnetClient(signer.secret(), undefined, {
    now: () => new Date("2026-12-13T10:20:30.456Z"),
    server: {
      loadAccount: async () =>
        new Account(signer.publicKey(), "1") as unknown as Horizon.AccountResponse,
      fetchBaseFee: async () => 100,
      submitTransaction: async (transaction) => {
        submitted = transaction as Transaction;
        return {
          successful: true,
          hash: "ab".repeat(32),
          ledger: 7,
        } as Horizon.HorizonApi.SubmitTransactionResponse;
      },
    },
  });

  const result = await client.settleAndRecordAudit({
    taskId: "Meridian-01",
    destination: Keypair.random().publicKey(),
    amountXlm: "0.0000001",
    participants: ["Zoë", "研究员"],
    riskScore: 7.2,
    riskDecision: "approved",
    outcome: "approved",
  });

  const operation = submitted?.operations.find(
    (entry) => entry.type === "manageData" && entry.name === `${result.auditKey}.sha256`
  );
  assert.ok(operation?.type === "manageData" && operation.value);
  const onChain = Buffer.from(operation.value).toString("hex");
  const exported = Buffer.from(result.auditArtifact.payload, "base64");
  assert.equal(onChain, createHash("sha256").update(exported).digest("hex"));
  assert.equal(verifyAuditArtifact(result.auditArtifact, onChain).status, "match");
  assert.ok(!JSON.stringify(result).includes(signer.secret()));
});
