# contract-scanner

CLI tool that scans a range of EVM-compatible blockchain blocks for newly deployed smart contracts and analyzes their bytecode. For each contract found it extracts function selectors (resolved via a local dictionary and the [4byte.directory](https://www.4byte.directory/) API), detects token standards (ERC-20, ERC-721, ERC-1155), and reports capabilities such as proxy patterns, pausability, minting, and DeFi operations. Results are printed to the console and saved to a JSON file.

## Prerequisites

- **Node.js** (v16+)
- **npm**
- An **RPC endpoint** for the target EVM chain (e.g. Infura, Alchemy, or a local node)

## Setup

```bash
git clone https://github.com/moontography/contract-scanner.git
cd contract-scanner
npm install
```

## Usage

Set the `RPC_URL` environment variable, then run the scanner with a block range:

```bash
RPC_URL=https://mainnet.infura.io/v3/YOUR_KEY npm run scan -- --from 19000000 --to 19000010
```

### Options

| Flag | Description | Required |
|---|---|---|
| `--from <block>` | Start block number | Yes |
| `--to <block>` | End block number | Yes |
| `-o, --output <file>` | Output JSON file path (default: `output.json`) | No |
