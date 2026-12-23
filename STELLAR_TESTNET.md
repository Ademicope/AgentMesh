# Stellar Testnet runbook

AgentMesh was rebuilt for **Stellar Meridian 2026**.

## Bootstrap

```bash
pnpm stellar:bootstrap
```

This creates and Friendbot-funds an orchestrator plus three agent accounts, writes each agent&apos;s `manageData` registry, and saves testnet-only secrets in ignored `.env.local`.

## Verify identities

```bash
pnpm stellar:verify
```

The verifier loads all three accounts through Horizon and confirms that `agent.name` and `agent.role` are present.

## Verify an execution

After a task reaches `execution-complete`, open its transaction hash at:

```text
https://stellar.expert/explorer/testnet/tx/<transaction-hash>
```

The transaction contains the native payment plus the `audit.<task-id>.*` account data operations.

Verified Meridian smoke transaction:

```text
3892b4b5cc4f08d7c093a61ee5411e0712a3ea3a8725ba40ad85d78c7e2eb063
ledger 5973063 · 1 payment · 3 manageData operations
```

## Verify an audit artifact offline

New receipts store the exact bytes behind `audit.<task-id>.sha256`. On the task
page choose **Download JSON** under *audit artifact*, or save the response of
`GET /tasks/<task-id>` from the backend. Copy the expected digest from the
`audit.<task-id>.sha256` operation in the transaction, not from the artifact,
then run:

```bash
pnpm audit:verify agentmesh-audit-<task-id>.json <expected-digest>
```

The command makes no network requests. The digest may be 64 hex characters or
the base64 value Horizon returns.

| Exit code | Meaning |
| --- | --- |
| `0` | `MATCH`: the bytes hash to the expected digest; the decoded payload is printed |
| `1` | `MISMATCH`: the content is not what was recorded |
| `2` | `MISSING` or `INVALID`: no artifact, a malformed encoding, or an unsupported version |

### Artifact format, version 1

```json
{
  "version": 1,
  "algorithm": "sha256",
  "encoding": "base64",
  "payload": "<base64 of the hashed bytes>",
  "digest": "<64 lowercase hex characters>"
}
```

`payload` is canonical, padded RFC 4648 base64. It decodes to compact UTF-8 JSON
without a byte order mark, with fields in this order: `taskId`, `participants`,
`riskScore` (omitted when absent), `riskDecision`, `outcome`, `completedAt`.
Hash the decoded bytes as they are: reformatting the JSON, reordering fields or
normalizing Unicode changes the digest. Task prompts and environment values are
not part of the payload.

### Older receipts

Receipts created before artifacts were stored report `MISSING`. Their hashed
bytes included a completion timestamp that was not kept, so do not rebuild an
artifact from the task record. The payment, risk entry and on-chain digest can
still be inspected in the transaction.

## Reset disposable testnet identities

Move the ignored `.env.local` out of the project, then run the bootstrap command again. Do not reuse any of these seeds on mainnet.
