const bs58Module = require('bs58');
const { getSolanaConnection, isValidSolanaAddress } = require('../utils/solana');

const bs58Decode =
  bs58Module && typeof bs58Module.decode === 'function'
    ? bs58Module.decode.bind(bs58Module)
    : bs58Module?.default?.decode;

const normalizeExpectedWallets = body => {
  const expected = [];

  if (body && typeof body === 'object') {
    if (Array.isArray(body.wallets)) expected.push(...body.wallets);
    if (typeof body.clientWallet === 'string') expected.push(body.clientWallet);
    if (typeof body.freelancerWallet === 'string') expected.push(body.freelancerWallet);
    if (body.wallets && typeof body.wallets === 'object' && !Array.isArray(body.wallets)) {
      if (typeof body.wallets.clientWallet === 'string') expected.push(body.wallets.clientWallet);
      if (typeof body.wallets.freelancerWallet === 'string') expected.push(body.wallets.freelancerWallet);
      if (typeof body.wallets.client === 'string') expected.push(body.wallets.client);
      if (typeof body.wallets.freelancer === 'string') expected.push(body.wallets.freelancer);
    }
  }

  return Array.from(new Set(expected.map(w => String(w).trim()).filter(Boolean)));
};

const isValidSignature = signature => {
  if (!signature || typeof signature !== 'string') return false;
  if (typeof bs58Decode !== 'function') return false;
  try {
    const decoded = bs58Decode(signature);
    return decoded.length === 64;
  } catch {
    return false;
  }
};

const extractAccountKeyStrings = parsedTx => {
  const keys = parsedTx?.transaction?.message?.accountKeys;
  if (!Array.isArray(keys)) return [];

  return keys
    .map(k => {
      const pubkey = k && typeof k === 'object' && k.pubkey ? k.pubkey : k;
      if (!pubkey) return null;
      if (typeof pubkey === 'string') return pubkey;
      if (typeof pubkey.toBase58 === 'function') return pubkey.toBase58();
      if (typeof pubkey.toString === 'function') return pubkey.toString();
      return null;
    })
    .filter(Boolean);
};

const verifyTx = async (req, res) => {
  try {
    const signature = req.body?.signature;
    const expectedWallets = normalizeExpectedWallets(req.body);

    if (!isValidSignature(signature)) {
      return res.status(400).json({
        ok: false,
        error: { code: 'INVALID_SIGNATURE', message: 'Invalid transaction signature' },
      });
    }

    const invalidWallets = expectedWallets.filter(w => !isValidSolanaAddress(w));
    if (invalidWallets.length > 0) {
      return res.status(400).json({
        ok: false,
        error: {
          code: 'INVALID_WALLETS',
          message: 'One or more expected wallets are invalid',
          invalidWallets,
        },
      });
    }

    const connection = getSolanaConnection();

    const statusResp = await connection.getSignatureStatuses([signature], {
      searchTransactionHistory: true,
    });
    const status = statusResp?.value?.[0] || null;

    if (!status) {
      return res.status(404).json({
        ok: false,
        error: { code: 'TX_NOT_FOUND', message: 'Transaction not found on devnet' },
      });
    }

    if (status.err) {
      return res.status(400).json({
        ok: false,
        error: { code: 'TX_FAILED', message: 'Transaction failed on-chain', details: status.err },
      });
    }

    if (status.confirmationStatus !== 'confirmed' && status.confirmationStatus !== 'finalized') {
      return res.status(409).json({
        ok: false,
        error: { code: 'TX_NOT_CONFIRMED', message: 'Transaction is not confirmed yet' },
        confirmationStatus: status.confirmationStatus ?? null,
      });
    }

    const parsedTx = await connection.getParsedTransaction(signature, {
      commitment: 'confirmed',
      maxSupportedTransactionVersion: 0,
    });

    if (!parsedTx) {
      return res.status(404).json({
        ok: false,
        error: { code: 'TX_NOT_AVAILABLE', message: 'Transaction not available from RPC' },
      });
    }

    if (parsedTx.meta?.err) {
      return res.status(400).json({
        ok: false,
        error: { code: 'TX_FAILED', message: 'Transaction failed on-chain', details: parsedTx.meta.err },
      });
    }

    const accountKeys = extractAccountKeyStrings(parsedTx);
    const accountKeySet = new Set(accountKeys);

    const missingWallets = expectedWallets.filter(w => !accountKeySet.has(w));
    if (missingWallets.length > 0) {
      return res.status(400).json({
        ok: false,
        error: {
          code: 'WALLETS_NOT_INVOLVED',
          message: 'Transaction does not include all expected wallets',
          missingWallets,
        },
      });
    }

    return res.json({
      ok: true,
      signature,
      network: process.env.SOLANA_NETWORK || 'devnet',
      confirmationStatus: status.confirmationStatus ?? null,
      slot: status.slot ?? parsedTx.slot ?? null,
      expectedWallets,
      accountKeys,
    });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: error?.message || 'Server error' },
    });
  }
};

module.exports = { verifyTx };
