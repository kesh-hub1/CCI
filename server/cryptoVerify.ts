import QRCode from 'qrcode';
import { INITIAL_TICKERS, INITIAL_WALLETS } from '../shared/types.ts';

export interface AddressValidationResult {
  valid: boolean;
  reason?: string;
}

export function validateCryptoAddress(ticker: string, address: string): AddressValidationResult {
  const clean = address.trim();
  const upper = ticker.toUpperCase();

  if (!clean) {
    return { valid: false, reason: 'Destination address cannot be empty.' };
  }

  if (upper === 'BTC') {
    const bech32 = /^bc1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{25,87}$/;
    const base58 = /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/;
    if (!bech32.test(clean) && !base58.test(clean)) {
      return {
        valid: false,
        reason: 'Invalid Bitcoin mainnet address format (expected bc1..., 1..., or 3...).',
      };
    }
    return { valid: true };
  }

  if (upper === 'ETH') {
    if (!/^0x[a-fA-F0-9]{40}$/.test(clean)) {
      return {
        valid: false,
        reason: 'Invalid Ethereum mainnet address format (expected 0x followed by 40 hex characters).',
      };
    }
    return { valid: true };
  }

  if (upper === 'SOL') {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(clean)) {
      return {
        valid: false,
        reason: 'Invalid Solana mainnet Base58 address format.',
      };
    }
    return { valid: true };
  }

  if (upper === 'XRP') {
    if (!/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(clean)) {
      return {
        valid: false,
        reason: 'Invalid XRP Ledger classic address format (expected r...).',
      };
    }
    return { valid: true };
  }

  if (clean.length < 16 || clean.length > 128) {
    return { valid: false, reason: 'Wallet address length is outside valid bounds.' };
  }
  return { valid: true };
}

export function validateTxHashFormat(ticker: string, txHash: string): boolean {
  const clean = txHash.trim();
  const upper = ticker.toUpperCase();
  if (upper === 'BTC' || upper === 'XRP') {
    return /^[a-fA-F0-9]{64}$/.test(clean);
  }
  if (upper === 'ETH') {
    return /^0x[a-fA-F0-9]{64}$/.test(clean);
  }
  if (upper === 'SOL') {
    return /^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(clean);
  }
  return clean.length >= 24;
}

export interface BlockchainVerificationResult {
  verified: boolean;
  pendingConfirmation: boolean;
  amount: number;
  confirmations: number;
  destinationMatched: boolean;
  network: string;
  txHash: string;
  message: string;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 7000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyBlockchainDeposit(
  ticker: string,
  network: string,
  expectedAddress: string,
  txHash: string,
  minConfirmations: number,
): Promise<BlockchainVerificationResult> {
  const cleanHash = txHash.trim();
  const upper = ticker.toUpperCase();

  if (!validateTxHashFormat(upper, cleanHash)) {
    return {
      verified: false,
      pendingConfirmation: false,
      amount: 0,
      confirmations: 0,
      destinationMatched: false,
      network,
      txHash: cleanHash,
      message: `Invalid transaction hash format for ${network}.`,
    };
  }

  try {
    if (upper === 'BTC') {
      const txRes = await fetchWithTimeout(`https://mempool.space/api/tx/${cleanHash}`);
      if (!txRes.ok) {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: false,
          network,
          txHash: cleanHash,
          message:
            txRes.status === 404
              ? 'Transaction hash not found on Bitcoin mainnet.'
              : 'Unable to query Bitcoin mainnet explorer at this moment.',
        };
      }
      const tx = (await txRes.json()) as {
        status?: { confirmed?: boolean; block_height?: number };
        vout?: Array<{ scriptpubkey_address?: string; value?: number }>;
      };

      const matchedSats = (tx.vout || [])
        .filter((o) => o.scriptpubkey_address === expectedAddress)
        .reduce((acc, o) => acc + (o.value || 0), 0);

      if (matchedSats <= 0) {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: false,
          network,
          txHash: cleanHash,
          message: 'Transaction exists on Bitcoin mainnet, but destination address does not match CCI vault address.',
        };
      }

      let confirmations = 0;
      if (tx.status?.confirmed && tx.status.block_height) {
        const tipRes = await fetchWithTimeout('https://mempool.space/api/blocks/tip/height');
        if (tipRes.ok) {
          const tipHeight = Number(await tipRes.text());
          confirmations = Math.max(1, tipHeight - tx.status.block_height + 1);
        } else {
          confirmations = 1;
        }
      }

      const btcAmount = matchedSats / 1e8;
      if (confirmations < minConfirmations) {
        return {
          verified: false,
          pendingConfirmation: true,
          amount: btcAmount,
          confirmations,
          destinationMatched: true,
          network,
          txHash: cleanHash,
          message: `Deposit detected (${btcAmount} BTC) with ${confirmations}/${minConfirmations} confirmations. Waiting for required confirmations.`,
        };
      }

      return {
        verified: true,
        pendingConfirmation: false,
        amount: btcAmount,
        confirmations,
        destinationMatched: true,
        network,
        txHash: cleanHash,
        message: `Verified ${btcAmount} BTC on Bitcoin mainnet with ${confirmations} confirmations.`,
      };
    }

    if (upper === 'ETH') {
      const rpcUrl = 'https://ethereum-rpc.publicnode.com';
      const [txRes, receiptRes, blockRes] = await Promise.all([
        fetchWithTimeout(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'eth_getTransactionByHash',
            params: [cleanHash],
          }),
        }),
        fetchWithTimeout(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 2,
            method: 'eth_getTransactionReceipt',
            params: [cleanHash],
          }),
        }),
        fetchWithTimeout(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 3,
            method: 'eth_blockNumber',
            params: [],
          }),
        }),
      ]);

      if (!txRes.ok || !receiptRes.ok) {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: false,
          network,
          txHash: cleanHash,
          message: 'Ethereum mainnet RPC temporarily unreachable.',
        };
      }

      const txJson = (await txRes.json()) as {
        result?: { to?: string; value?: string; blockNumber?: string } | null;
      };
      const receiptJson = (await receiptRes.json()) as {
        result?: { status?: string; blockNumber?: string } | null;
      };
      const blockJson = blockRes.ok
        ? ((await blockRes.json()) as { result?: string })
        : { result: undefined };

      const tx = txJson.result;
      if (!tx) {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: false,
          network,
          txHash: cleanHash,
          message: 'Transaction hash not found on Ethereum mainnet.',
        };
      }

      if (!tx.to || tx.to.toLowerCase() !== expectedAddress.toLowerCase()) {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: false,
          network,
          txHash: cleanHash,
          message: 'Ethereum transaction destination does not match CCI ETH deposit address.',
        };
      }

      const wei = BigInt(tx.value || '0x0');
      const ethAmount = Number(wei) / 1e18;
      if (ethAmount <= 0) {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: true,
          network,
          txHash: cleanHash,
          message: 'Transaction transfers 0 native ETH (token transfers are not auto-credited).',
        };
      }

      const receipt = receiptJson.result;
      if (!receipt || !receipt.blockNumber) {
        return {
          verified: false,
          pendingConfirmation: true,
          amount: ethAmount,
          confirmations: 0,
          destinationMatched: true,
          network,
          txHash: cleanHash,
          message: 'Ethereum transaction is pending block inclusion.',
        };
      }

      if (receipt.status !== '0x1') {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: true,
          network,
          txHash: cleanHash,
          message: 'Ethereum transaction reverted on-chain (status 0x0).',
        };
      }

      const txBlock = parseInt(receipt.blockNumber, 16);
      const latestBlock = blockJson.result ? parseInt(blockJson.result, 16) : txBlock;
      const confirmations = Math.max(1, latestBlock - txBlock + 1);

      if (confirmations < minConfirmations) {
        return {
          verified: false,
          pendingConfirmation: true,
          amount: ethAmount,
          confirmations,
          destinationMatched: true,
          network,
          txHash: cleanHash,
          message: `Deposit detected (${ethAmount} ETH) with ${confirmations}/${minConfirmations} confirmations.`,
        };
      }

      return {
        verified: true,
        pendingConfirmation: false,
        amount: ethAmount,
        confirmations,
        destinationMatched: true,
        network,
        txHash: cleanHash,
        message: `Verified ${ethAmount} ETH on Ethereum mainnet with ${confirmations} confirmations.`,
      };
    }

    if (upper === 'SOL') {
      const rpcRes = await fetchWithTimeout('https://api.mainnet-beta.solana.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getTransaction',
          params: [
            cleanHash,
            { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'finalized' },
          ],
        }),
      });

      if (!rpcRes.ok) {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: false,
          network,
          txHash: cleanHash,
          message: 'Solana mainnet RPC temporarily unreachable.',
        };
      }

      const rpcJson = (await rpcRes.json()) as {
        result?: {
          meta?: {
            err: unknown;
            preBalances?: number[];
            postBalances?: number[];
          };
          transaction?: {
            message?: {
              accountKeys?: Array<{ pubkey?: string } | string>;
            };
          };
        } | null;
      };

      const result = rpcJson.result;
      if (!result) {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: false,
          network,
          txHash: cleanHash,
          message: 'Finalized transaction not found on Solana mainnet.',
        };
      }

      if (result.meta?.err) {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: false,
          network,
          txHash: cleanHash,
          message: 'Solana transaction failed execution on-chain.',
        };
      }

      const keys = (result.transaction?.message?.accountKeys || []).map((k) =>
        typeof k === 'string' ? k : k.pubkey || '',
      );
      const idx = keys.indexOf(expectedAddress);
      if (idx === -1) {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: false,
          network,
          txHash: cleanHash,
          message: 'Solana transaction does not credit the CCI SOL vault address.',
        };
      }

      const pre = result.meta?.preBalances?.[idx] ?? 0;
      const post = result.meta?.postBalances?.[idx] ?? 0;
      const deltaLamports = post - pre;
      if (deltaLamports <= 0) {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: true,
          network,
          txHash: cleanHash,
          message: 'No net SOL credit detected for CCI vault address in this transaction.',
        };
      }

      const solAmount = deltaLamports / 1e9;
      return {
        verified: true,
        pendingConfirmation: false,
        amount: solAmount,
        confirmations: minConfirmations,
        destinationMatched: true,
        network,
        txHash: cleanHash,
        message: `Verified finalized transfer of ${solAmount} SOL on Solana mainnet.`,
      };
    }

    if (upper === 'XRP') {
      const xrplRes = await fetchWithTimeout('https://xrplcluster.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: 'tx',
          params: [{ transaction: cleanHash, binary: false }],
        }),
      });

      if (!xrplRes.ok) {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: false,
          network,
          txHash: cleanHash,
          message: 'XRP Ledger node temporarily unreachable.',
        };
      }

      const xrplJson = (await xrplRes.json()) as {
        result?: {
          status?: string;
          validated?: boolean;
          TransactionType?: string;
          Destination?: string;
          Amount?: string | unknown;
          meta?: { TransactionResult?: string; delivered_amount?: string | unknown };
        };
      };

      const tx = xrplJson.result;
      if (!tx || tx.status === 'error') {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: false,
          network,
          txHash: cleanHash,
          message: 'Transaction hash not found on XRP Ledger mainnet.',
        };
      }

      if (tx.TransactionType !== 'Payment' || tx.Destination !== expectedAddress) {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: false,
          network,
          txHash: cleanHash,
          message: 'XRP Ledger transaction is not a Payment to the CCI XRP vault address.',
        };
      }

      if (!tx.validated) {
        return {
          verified: false,
          pendingConfirmation: true,
          amount: 0,
          confirmations: 0,
          destinationMatched: true,
          network,
          txHash: cleanHash,
          message: 'XRP transaction is not yet validated in a closed ledger.',
        };
      }

      if (tx.meta?.TransactionResult !== 'tesSUCCESS') {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: true,
          network,
          txHash: cleanHash,
          message: `XRP transaction failed with result ${tx.meta?.TransactionResult || 'unknown'}.`,
        };
      }

      const rawDelivered = tx.meta?.delivered_amount ?? tx.Amount;
      if (typeof rawDelivered !== 'string') {
        return {
          verified: false,
          pendingConfirmation: false,
          amount: 0,
          confirmations: 0,
          destinationMatched: true,
          network,
          txHash: cleanHash,
          message: 'Non-XRP issued currency payment cannot be credited as native XRP.',
        };
      }

      const xrpAmount = Number(rawDelivered) / 1e6;
      return {
        verified: true,
        pendingConfirmation: false,
        amount: xrpAmount,
        confirmations: 1,
        destinationMatched: true,
        network,
        txHash: cleanHash,
        message: `Verified ${xrpAmount} XRP on XRP Ledger mainnet (tesSUCCESS).`,
      };
    }

    return {
      verified: false,
      pendingConfirmation: false,
      amount: 0,
      confirmations: 0,
      destinationMatched: false,
      network,
      txHash: cleanHash,
      message: `Automated verification for ${upper} requires administrator node configuration.`,
    };
  } catch (err) {
    return {
      verified: false,
      pendingConfirmation: false,
      amount: 0,
      confirmations: 0,
      destinationMatched: false,
      network,
      txHash: cleanHash,
      message:
        err instanceof Error
          ? `Blockchain verification network error: ${err.message}`
          : 'Blockchain verification request failed.',
    };
  }
}

export async function checkXrpDestinationTagRequirement(address: string): Promise<{
  checkedOnLedger: boolean;
  requireDestTag: boolean;
  note: string;
}> {
  try {
    const res = await fetchWithTimeout('https://xrplcluster.com', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        method: 'account_info',
        params: [{ account: address, ledger_index: 'validated' }],
      }),
    });
    if (!res.ok) {
      throw new Error('XRPL node unavailable');
    }
    const data = (await res.json()) as {
      result?: {
        account_data?: { Flags?: number };
        error?: string;
      };
    };
    const flags = data.result?.account_data?.Flags;
    if (typeof flags === 'number') {
      // lsfRequireDestTag = 0x00020000 (131072)
      const required = (flags & 0x00020000) !== 0;
      return {
        checkedOnLedger: true,
        requireDestTag: required,
        note: required
          ? 'Verified on XRP Ledger: RequireDestTag flag is ENABLED on this receiving wallet.'
          : 'Verified on XRP Ledger: RequireDestTag flag is NOT set on this dedicated receiving address; no destination tag is required.',
      };
    }
    return {
      checkedOnLedger: true,
      requireDestTag: false,
      note: 'Account checked on XRP Ledger: no RequireDestTag enforcement found for this address.',
    };
  } catch {
    return {
      checkedOnLedger: false,
      requireDestTag: false,
      note: INITIAL_WALLETS.XRP.destinationTagNote,
    };
  }
}

export async function verifyAllInitialQrCodes(): Promise<
  Array<{ ticker: string; address: string; qrModuleCount: number; verified: boolean }>
> {
  const results: Array<{ ticker: string; address: string; qrModuleCount: number; verified: boolean }> = [];
  for (const ticker of INITIAL_TICKERS) {
    const spec = INITIAL_WALLETS[ticker];
    const qr = QRCode.create(spec.address, { errorCorrectionLevel: 'M' });
    const svg = await QRCode.toString(spec.address, { type: 'svg', errorCorrectionLevel: 'M' });
    results.push({
      ticker: spec.ticker,
      address: spec.address,
      qrModuleCount: qr.modules.size,
      verified: qr.modules.size > 0 && svg.includes('<svg'),
    });
  }
  return results;
}

export interface DetectedInboundTx {
  ticker: string;
  network: string;
  destinationAddress: string;
  txHash: string;
  amount: number;
  confirmations: number;
  confirmed: boolean;
  detectedAt: string;
}

/**
 * Queries public blockchain explorers/RPCs for recent inbound deposits to the
 * configured CCI vault addresses so admins immediately see newly detected transfers.
 */
export async function scanRecentVaultDeposits(
  ticker: string,
  network: string,
  vaultAddress: string,
  minConfirmations: number,
): Promise<DetectedInboundTx[]> {
  const upper = ticker.toUpperCase();
  const found: DetectedInboundTx[] = [];
  const nowIso = new Date().toISOString();

  try {
    if (upper === 'BTC') {
      const [txsRes, tipRes] = await Promise.all([
        fetchWithTimeout(`https://mempool.space/api/address/${vaultAddress}/txs`),
        fetchWithTimeout('https://mempool.space/api/blocks/tip/height'),
      ]);
      if (!txsRes.ok) return [];
      const tipHeight = tipRes.ok ? Number(await tipRes.text()) : 0;
      const txs = (await txsRes.json()) as Array<{
        txid?: string;
        status?: { confirmed?: boolean; block_height?: number; block_time?: number };
        vout?: Array<{ scriptpubkey_address?: string; value?: number }>;
      }>;

      for (const tx of txs.slice(0, 12)) {
        if (!tx.txid) continue;
        const sats = (tx.vout || [])
          .filter((o) => o.scriptpubkey_address === vaultAddress)
          .reduce((acc, o) => acc + (o.value || 0), 0);
        if (sats <= 0) continue;
        const confs =
          tx.status?.confirmed && tx.status.block_height && tipHeight
            ? Math.max(1, tipHeight - tx.status.block_height + 1)
            : tx.status?.confirmed
              ? 1
              : 0;
        found.push({
          ticker: 'BTC',
          network,
          destinationAddress: vaultAddress,
          txHash: tx.txid,
          amount: sats / 1e8,
          confirmations: confs,
          confirmed: confs >= minConfirmations,
          detectedAt: tx.status?.block_time
            ? new Date(tx.status.block_time * 1000).toISOString()
            : nowIso,
        });
      }
      return found;
    }

    if (upper === 'SOL') {
      const sigRes = await fetchWithTimeout('https://api.mainnet-beta.solana.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getSignaturesForAddress',
          params: [vaultAddress, { limit: 8, commitment: 'finalized' }],
        }),
      });
      if (!sigRes.ok) return [];
      const sigJson = (await sigRes.json()) as {
        result?: Array<{ signature?: string; err?: unknown; blockTime?: number }>;
      };
      for (const sig of (sigJson.result || []).slice(0, 5)) {
        if (!sig.signature || sig.err) continue;
        const check = await verifyBlockchainDeposit(
          'SOL',
          network,
          vaultAddress,
          sig.signature,
          minConfirmations,
        );
        if (check.verified && check.amount > 0) {
          found.push({
            ticker: 'SOL',
            network,
            destinationAddress: vaultAddress,
            txHash: sig.signature,
            amount: check.amount,
            confirmations: check.confirmations,
            confirmed: true,
            detectedAt: sig.blockTime ? new Date(sig.blockTime * 1000).toISOString() : nowIso,
          });
        }
      }
      return found;
    }

    if (upper === 'XRP') {
      const res = await fetchWithTimeout('https://xrplcluster.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: 'account_tx',
          params: [{ account: vaultAddress, limit: 10 }],
        }),
      });
      if (!res.ok) return [];
      const json = (await res.json()) as {
        result?: {
          transactions?: Array<{
            validated?: boolean;
            tx?: {
              hash?: string;
              TransactionType?: string;
              Destination?: string;
              Amount?: string | unknown;
            };
            meta?: { TransactionResult?: string; delivered_amount?: string | unknown };
          }>;
        };
      };
      for (const entry of json.result?.transactions || []) {
        const tx = entry.tx;
        if (
          !tx?.hash ||
          tx.TransactionType !== 'Payment' ||
          tx.Destination !== vaultAddress ||
          entry.meta?.TransactionResult !== 'tesSUCCESS'
        ) {
          continue;
        }
        const rawAmt = entry.meta?.delivered_amount ?? tx.Amount;
        if (typeof rawAmt !== 'string') continue;
        const xrpAmount = Number(rawAmt) / 1e6;
        if (xrpAmount <= 0) continue;
        found.push({
          ticker: 'XRP',
          network,
          destinationAddress: vaultAddress,
          txHash: tx.hash,
          amount: xrpAmount,
          confirmations: entry.validated ? 1 : 0,
          confirmed: Boolean(entry.validated),
          detectedAt: nowIso,
        });
      }
      return found;
    }
  } catch {
    return [];
  }

  return found;
}

