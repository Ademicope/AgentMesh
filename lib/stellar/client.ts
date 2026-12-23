import { createHash } from "node:crypto";
import {
  Asset,
  Horizon,
  Keypair,
  Memo,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import type { AuditArtifact } from "@/lib/types";
import { createAuditArtifact, encodeAuditPayload } from "./audit";
import { STELLAR_TESTNET } from "./config";

export type SettlementRequest = {
  taskId: string;
  destination: string;
  amountXlm: string;
  participants: string[];
  riskScore?: number;
  riskDecision: "approved" | "rejected";
  outcome: string;
};

export type SettlementResult = {
  operationId: string;
  txHash: string;
  ledger: number;
  feeCharged: string;
  auditKey: string;
  sourceAccount: string;
  destinationAccount: string;
  amountXlm: string;
  /** Exact bytes behind the on-chain audit digest. */
  auditArtifact: AuditArtifact;
};

type HorizonApi = Pick<
  Horizon.Server,
  "loadAccount" | "fetchBaseFee" | "submitTransaction"
>;

export class StellarTestnetClient {
  private readonly server: HorizonApi;
  private readonly signer: Keypair;
  private readonly now: () => Date;

  constructor(
    secret: string,
    horizonUrl = STELLAR_TESTNET.horizonUrl,
    overrides: { server?: HorizonApi; now?: () => Date } = {}
  ) {
    if (!secret) {
      throw new Error("STELLAR_EXECUTOR_SECRET is required for testnet execution");
    }
    this.signer = Keypair.fromSecret(secret);
    this.server = overrides.server ?? new Horizon.Server(horizonUrl);
    this.now = overrides.now ?? (() => new Date());
  }

  get publicKey(): string {
    return this.signer.publicKey();
  }

  async settleAndRecordAudit(request: SettlementRequest): Promise<SettlementResult> {
    if (!StrKey.isValidEd25519PublicKey(request.destination)) {
      throw new Error("STELLAR_EXECUTION_DESTINATION must be a valid G... account");
    }

    const source = await this.server.loadAccount(this.publicKey);
    const baseFee = await this.server.fetchBaseFee();
    const auditKey = `audit.${sanitizeTaskId(request.taskId)}`;
    const auditArtifact = createAuditArtifact(encodeAuditPayload(request, this.now()));
    // Sign the artifact's own digest so the export and the ledger cannot diverge.
    const auditDigest = Buffer.from(auditArtifact.digest, "hex");
    const participantDigest = createHash("sha256")
      .update(request.participants.join(","))
      .digest("hex");

    const transaction = new TransactionBuilder(source, {
      fee: String(baseFee),
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.payment({
          destination: request.destination,
          asset: Asset.native(),
          amount: request.amountXlm,
        })
      )
      .addOperation(Operation.manageData({ name: `${auditKey}.sha256`, value: auditDigest }))
      .addOperation(
        Operation.manageData({
          name: `${auditKey}.risk`,
          value: `${request.riskDecision}:${request.riskScore ?? "n/a"}`,
        })
      )
      .addOperation(
        Operation.manageData({
          name: `${auditKey}.agents`,
          value: participantDigest,
        })
      )
      .addMemo(Memo.text(`agentmesh:${sanitizeTaskId(request.taskId)}`.slice(0, 28)))
      .setTimeout(60)
      .build();

    transaction.sign(this.signer);
    const result = await this.server.submitTransaction(transaction);
    if (!result.successful) {
      throw new Error(`Stellar transaction ${result.hash} was not successful`);
    }

    return {
      operationId: auditKey,
      txHash: result.hash,
      ledger: result.ledger,
      feeCharged: transaction.fee,
      auditKey,
      sourceAccount: this.publicKey,
      destinationAccount: request.destination,
      amountXlm: request.amountXlm,
      auditArtifact,
    };
  }
}

export function sanitizeTaskId(taskId: string): string {
  return taskId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12) || "task";
}
