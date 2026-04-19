const fs = require('fs');
const path = require('path');
const { Keypair } = require('@solana/web3.js');

const args = new Set(process.argv.slice(2));
const force = args.has('--force');

const walletPath = path.resolve(__dirname, '..', 'wallet.json');

if (fs.existsSync(walletPath) && !force) {
  process.stderr.write(
    `wallet.json already exists at ${walletPath}. Re-run with --force to overwrite.\n`
  );
  process.exit(1);
}

const keypair = Keypair.generate();
const secretKey = Array.from(keypair.secretKey);

fs.writeFileSync(walletPath, JSON.stringify(secretKey, null, 2), {
  encoding: 'utf8',
  mode: 0o600,
});

process.stdout.write(`${keypair.publicKey.toBase58()}\n`);
