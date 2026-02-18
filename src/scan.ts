import { ethers } from "ethers";
import { Command } from "commander";
import * as fs from "fs";

// ─── Known function selectors for standard detection ────────────────────────

const KNOWN_SELECTORS: Record<string, string> = {
  // ERC-20
  "06fdde03": "name()",
  "95d89b41": "symbol()",
  "313ce567": "decimals()",
  "18160ddd": "totalSupply()",
  "70a08231": "balanceOf(address)",
  a9059cbb: "transfer(address,uint256)",
  "23b872dd": "transferFrom(address,address,uint256)",
  "095ea7b3": "approve(address,uint256)",
  dd62ed3e: "allowance(address,address)",

  // ERC-721
  "6352211e": "ownerOf(uint256)",
  "42842e0e": "safeTransferFrom(address,address,uint256)",
  b88d4fde: "safeTransferFrom(address,address,uint256,bytes)",
  "081812fc": "getApproved(uint256)",
  e985e9c5: "isApprovedForAll(address,address)",
  a22cb465: "setApprovalForAll(address,bool)",
  c87b56dd: "tokenURI(uint256)",

  // ERC-1155
  "00fdd58e": "balanceOf(address,uint256)",
  "4e1273f4": "balanceOfBatch(address[],uint256[])",
  f242432a: "safeTransferFrom(address,address,uint256,uint256,bytes)",
  "2eb2c2d6": "safeBatchTransferFrom(address,address,uint256[],uint256[],bytes)",
  "0e89341c": "uri(uint256)",

  // ERC-165
  "01ffc9a7": "supportsInterface(bytes4)",

  // Common ownership / access
  "8da5cb5b": "owner()",
  f2fde38b: "transferOwnership(address)",
  "715018a6": "renounceOwnership()",

  // Proxy patterns
  "5c60da1b": "implementation()",
  "3659cfe6": "upgradeTo(address)",
  "4f1ef286": "upgradeToAndCall(address,bytes)",
  f851a440: "admin()",
  "8f283970": "changeAdmin(address)",

  // Common DeFi
  d0e30db0: "deposit()",
  "2e1a7d4d": "withdraw(uint256)",
  "38ed1739": "swapExactTokensForTokens(uint256,uint256,address[],address,uint256)",
  "7ff36ab5": "swapExactETHForTokens(uint256,address[],address,uint256)",
  e8e33700: "addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256)",

  // Minting
  "40c10f19": "mint(address,uint256)",
  a0712d68: "mint(uint256)",
  "6a627842": "mint(address)",
  "1249c58b": "mint()",

  // Pausable
  "8456cb59": "pause()",
  "3f4ba83a": "unpause()",
  "5c975abb": "paused()",

  // Miscellaneous
  "3ccfd60b": "withdraw()",
  "12065fe0": "getBalance()",
  "150b7a02": "onERC721Received(address,address,uint256,bytes)",
  f23a6e61: "onERC1155Received(address,address,uint256,uint256,bytes)",
  bc197c81: "onERC1155BatchReceived(address,address,uint256[],uint256[],bytes)",
};

// ─── Opcode definitions ─────────────────────────────────────────────────────

const OPCODES: Record<number, { name: string; push?: number }> = {
  0x00: { name: "STOP" },
  0x01: { name: "ADD" },
  0x02: { name: "MUL" },
  0x03: { name: "SUB" },
  0x04: { name: "DIV" },
  0x05: { name: "SDIV" },
  0x06: { name: "MOD" },
  0x10: { name: "LT" },
  0x11: { name: "GT" },
  0x12: { name: "SLT" },
  0x13: { name: "SGT" },
  0x14: { name: "EQ" },
  0x15: { name: "ISZERO" },
  0x16: { name: "AND" },
  0x17: { name: "OR" },
  0x18: { name: "XOR" },
  0x19: { name: "NOT" },
  0x1a: { name: "BYTE" },
  0x1b: { name: "SHL" },
  0x1c: { name: "SHR" },
  0x20: { name: "SHA3" },
  0x30: { name: "ADDRESS" },
  0x31: { name: "BALANCE" },
  0x32: { name: "ORIGIN" },
  0x33: { name: "CALLER" },
  0x34: { name: "CALLVALUE" },
  0x35: { name: "CALLDATALOAD" },
  0x36: { name: "CALLDATASIZE" },
  0x37: { name: "CALLDATACOPY" },
  0x38: { name: "CODESIZE" },
  0x39: { name: "CODECOPY" },
  0x3b: { name: "EXTCODESIZE" },
  0x3c: { name: "EXTCODECOPY" },
  0x3d: { name: "RETURNDATASIZE" },
  0x3e: { name: "RETURNDATACOPY" },
  0x3f: { name: "EXTCODEHASH" },
  0x40: { name: "BLOCKHASH" },
  0x41: { name: "COINBASE" },
  0x42: { name: "TIMESTAMP" },
  0x43: { name: "NUMBER" },
  0x44: { name: "DIFFICULTY" },
  0x45: { name: "GASLIMIT" },
  0x46: { name: "CHAINID" },
  0x48: { name: "BASEFEE" },
  0x50: { name: "POP" },
  0x51: { name: "MLOAD" },
  0x52: { name: "MSTORE" },
  0x53: { name: "MSTORE8" },
  0x54: { name: "SLOAD" },
  0x55: { name: "SSTORE" },
  0x56: { name: "JUMP" },
  0x57: { name: "JUMPI" },
  0x58: { name: "PC" },
  0x59: { name: "MSIZE" },
  0x5a: { name: "GAS" },
  0x5b: { name: "JUMPDEST" },
  0xf0: { name: "CREATE" },
  0xf1: { name: "CALL" },
  0xf2: { name: "CALLCODE" },
  0xf3: { name: "RETURN" },
  0xf4: { name: "DELEGATECALL" },
  0xf5: { name: "CREATE2" },
  0xfa: { name: "STATICCALL" },
  0xfd: { name: "REVERT" },
  0xff: { name: "SELFDESTRUCT" },
};

// Add PUSH1-PUSH32, DUP1-DUP16, SWAP1-SWAP16, LOG0-LOG4
for (let i = 0; i < 32; i++) {
  OPCODES[0x60 + i] = { name: `PUSH${i + 1}`, push: i + 1 };
}
for (let i = 0; i < 16; i++) {
  OPCODES[0x80 + i] = { name: `DUP${i + 1}` };
  OPCODES[0x90 + i] = { name: `SWAP${i + 1}` };
}
for (let i = 0; i < 5; i++) {
  OPCODES[0xa0 + i] = { name: `LOG${i}` };
}

// ─── Bytecode analysis ──────────────────────────────────────────────────────

interface SelectorInfo {
  selector: string;
  signature: string | null;
}

interface BytecodeAnalysis {
  size: number;
  selectorCount: number;
  selectors: SelectorInfo[];
  opcodeStats: Record<string, number>;
  hasDelegatecall: boolean;
  hasSelfDestruct: boolean;
  hasCreate: boolean;
  hasCreate2: boolean;
  standards: string[];
  capabilities: string[];
}

function extractSelectors(bytecode: string): string[] {
  // Remove 0x prefix
  const code = bytecode.startsWith("0x") ? bytecode.slice(2) : bytecode;
  const bytes = Buffer.from(code, "hex");
  const selectors = new Set<string>();

  for (let i = 0; i < bytes.length; i++) {
    const opcode = bytes[i];
    const info = OPCODES[opcode];

    if (!info) continue;

    // PUSH4 followed by EQ is the classic selector dispatch pattern
    if (info.name === "PUSH4" && i + 4 < bytes.length) {
      const selector = bytes.subarray(i + 1, i + 5).toString("hex");
      // Look ahead for EQ within the next few opcodes (allowing for DUP, etc.)
      for (let j = i + 5; j < Math.min(i + 12, bytes.length); j++) {
        const nextOp = bytes[j];
        const nextInfo = OPCODES[nextOp];
        if (nextInfo?.name === "EQ") {
          selectors.add(selector);
          break;
        }
        // Skip over PUSH operands
        if (nextInfo?.push) {
          j += nextInfo.push;
        }
        // Stop at control flow
        if (
          nextInfo?.name === "JUMP" ||
          nextInfo?.name === "JUMPI" ||
          nextInfo?.name === "STOP" ||
          nextInfo?.name === "RETURN" ||
          nextInfo?.name === "REVERT"
        ) {
          break;
        }
      }
    }

    // Skip push data bytes
    if (info.push) {
      i += info.push;
    }
  }

  return Array.from(selectors);
}

function analyzeOpcodes(bytecode: string): Record<string, number> {
  const code = bytecode.startsWith("0x") ? bytecode.slice(2) : bytecode;
  const bytes = Buffer.from(code, "hex");
  const stats: Record<string, number> = {};

  for (let i = 0; i < bytes.length; i++) {
    const opcode = bytes[i];
    const info = OPCODES[opcode];
    const name = info?.name ?? `UNKNOWN(0x${opcode.toString(16)})`;
    stats[name] = (stats[name] || 0) + 1;

    if (info?.push) {
      i += info.push;
    }
  }

  return stats;
}

function detectStandards(selectors: Set<string>): string[] {
  const standards: string[] = [];

  // ERC-20 core
  const erc20Core = ["18160ddd", "70a08231", "a9059cbb", "095ea7b3", "dd62ed3e"];
  if (erc20Core.every((s) => selectors.has(s))) {
    standards.push("ERC-20 (Fungible Token)");
  }

  // ERC-721
  const erc721Core = ["6352211e", "42842e0e", "081812fc", "a22cb465", "e985e9c5"];
  if (erc721Core.filter((s) => selectors.has(s)).length >= 3) {
    standards.push("ERC-721 (NFT)");
  }

  // ERC-1155
  const erc1155Core = ["00fdd58e", "4e1273f4", "f242432a", "2eb2c2d6"];
  if (erc1155Core.filter((s) => selectors.has(s)).length >= 3) {
    standards.push("ERC-1155 (Multi-Token)");
  }

  // ERC-165
  if (selectors.has("01ffc9a7")) {
    standards.push("ERC-165 (Interface Detection)");
  }

  return standards;
}

function detectCapabilities(
  selectors: Set<string>,
  opcodeStats: Record<string, number>
): string[] {
  const caps: string[] = [];

  // Ownership
  if (selectors.has("8da5cb5b")) caps.push("Has owner/ownership");
  if (selectors.has("f2fde38b")) caps.push("Ownership is transferable");
  if (selectors.has("715018a6")) caps.push("Ownership can be renounced");

  // Proxy
  if (selectors.has("5c60da1b")) caps.push("Proxy: exposes implementation()");
  if (selectors.has("3659cfe6") || selectors.has("4f1ef286"))
    caps.push("Proxy: upgradeable");
  if (opcodeStats["DELEGATECALL"] > 0) caps.push("Uses DELEGATECALL (proxy-like)");

  // Pausable
  if (selectors.has("8456cb59") && selectors.has("3f4ba83a"))
    caps.push("Pausable (has pause/unpause)");

  // Minting
  const mintSelectors = ["40c10f19", "a0712d68", "6a627842", "1249c58b"];
  if (mintSelectors.some((s) => selectors.has(s))) caps.push("Has minting functionality");

  // DeFi
  if (selectors.has("d0e30db0")) caps.push("Has deposit()");
  if (selectors.has("2e1a7d4d") || selectors.has("3ccfd60b"))
    caps.push("Has withdraw()");
  if (selectors.has("38ed1739") || selectors.has("7ff36ab5"))
    caps.push("Has swap functionality (DEX-like)");
  if (selectors.has("e8e33700")) caps.push("Has addLiquidity()");

  // Dangerous opcodes
  if (opcodeStats["SELFDESTRUCT"] > 0)
    caps.push("⚠ Contains SELFDESTRUCT (can destroy contract)");
  if (opcodeStats["CREATE"] > 0) caps.push("Can deploy child contracts (CREATE)");
  if (opcodeStats["CREATE2"] > 0)
    caps.push("Can deploy child contracts deterministically (CREATE2)");

  // External calls
  if (opcodeStats["CALL"] > 0) caps.push("Makes external calls (CALL)");
  if (opcodeStats["STATICCALL"] > 0) caps.push("Makes read-only external calls (STATICCALL)");

  // Receiver hooks
  if (selectors.has("150b7a02")) caps.push("ERC-721 receiver (can receive NFTs)");
  if (selectors.has("f23a6e61") || selectors.has("bc197c81"))
    caps.push("ERC-1155 receiver (can receive multi-tokens)");

  return caps;
}

async function analyzeBytecode(bytecode: string): Promise<BytecodeAnalysis> {
  const selectors = extractSelectors(bytecode);
  const selectorSet = new Set(selectors);
  const opcodeStats = analyzeOpcodes(bytecode);

  // Resolve selectors: local lookup first, then 4byte.directory
  const resolvedSelectors: SelectorInfo[] = [];
  const unknownSelectors: string[] = [];

  for (const sel of selectors) {
    if (KNOWN_SELECTORS[sel]) {
      resolvedSelectors.push({ selector: sel, signature: KNOWN_SELECTORS[sel] });
    } else {
      unknownSelectors.push(sel);
    }
  }

  // Batch lookup unknown selectors against 4byte.directory
  for (const sel of unknownSelectors) {
    let signature: string | null = null;
    try {
      const resp = await fetch(
        `https://www.4byte.directory/api/v1/signatures/?hex_signature=0x${sel}&ordering=created_at`
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          results?: { text_signature: string }[];
        };
        if (data.results && data.results.length > 0) {
          signature = data.results[0].text_signature;
        }
      }
    } catch {
      // Ignore lookup failures
    }
    resolvedSelectors.push({ selector: sel, signature });
  }

  const codeHex = bytecode.startsWith("0x") ? bytecode.slice(2) : bytecode;

  return {
    size: codeHex.length / 2,
    selectorCount: selectors.length,
    selectors: resolvedSelectors,
    opcodeStats,
    hasDelegatecall: (opcodeStats["DELEGATECALL"] || 0) > 0,
    hasSelfDestruct: (opcodeStats["SELFDESTRUCT"] || 0) > 0,
    hasCreate: (opcodeStats["CREATE"] || 0) > 0,
    hasCreate2: (opcodeStats["CREATE2"] || 0) > 0,
    standards: detectStandards(selectorSet),
    capabilities: detectCapabilities(selectorSet, opcodeStats),
  };
}

// ─── Contract info gathering ────────────────────────────────────────────────

interface ContractInfo {
  address: string;
  deployer: string;
  txHash: string;
  blockNumber: number;
  timestamp: number;
  gasUsed: string;
  bytecodeSize: number;
  analysis: BytecodeAnalysis;
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const program = new Command();
  program
    .name("contract-scanner")
    .description("Scan EVM blocks for new contract deployments and analyze bytecode")
    .requiredOption("--from <block>", "Start block number", parseInt)
    .requiredOption("--to <block>", "End block number", parseInt)
    .option("-o, --output <file>", "Output JSON file path", "output.json")
    .parse(process.argv);

  const opts = program.opts();
  const fromBlock: number = opts.from;
  const toBlock: number = opts.to;
  const outputFile: string = opts.output;

  const rpcUrl = process.env.RPC_URL;
  if (!rpcUrl) {
    console.error("Error: RPC_URL environment variable is required.");
    process.exit(1);
  }

  if (fromBlock > toBlock) {
    console.error("Error: --from must be <= --to");
    process.exit(1);
  }

  const provider = new ethers.JsonRpcProvider(rpcUrl);

  console.log(`\n🔍 Contract Scanner`);
  console.log(`═══════════════════════════════════════════════════════`);
  console.log(`  RPC:    ${rpcUrl}`);
  console.log(`  Range:  ${fromBlock} → ${toBlock} (${toBlock - fromBlock + 1} blocks)`);
  console.log(`═══════════════════════════════════════════════════════\n`);

  const contracts: ContractInfo[] = [];

  for (let blockNum = fromBlock; blockNum <= toBlock; blockNum++) {
    process.stdout.write(`\rScanning block ${blockNum}/${toBlock}...`);

    const block = await provider.getBlock(blockNum, true);
    if (!block || !block.prefetchedTransactions) continue;

    for (const tx of block.prefetchedTransactions) {
      // Contract creation: tx.to is null
      if (tx.to !== null) continue;

      const receipt = await provider.getTransactionReceipt(tx.hash);
      if (!receipt || !receipt.contractAddress) continue;

      const contractAddress = receipt.contractAddress;
      const bytecode = await provider.getCode(contractAddress);

      if (bytecode === "0x" || bytecode.length <= 2) {
        // Contract creation that resulted in empty code (self-destructed in constructor, or failed)
        continue;
      }

      console.log(`\n\n┌─────────────────────────────────────────────────────┐`);
      console.log(`│  NEW CONTRACT FOUND                                 │`);
      console.log(`└─────────────────────────────────────────────────────┘`);
      console.log(`  Address:      ${contractAddress}`);
      console.log(`  Deployer:     ${tx.from}`);
      console.log(`  TX Hash:      ${tx.hash}`);
      console.log(`  Block:        ${blockNum}`);
      console.log(`  Timestamp:    ${new Date(block.timestamp * 1000).toISOString()}`);
      console.log(`  Gas Used:     ${receipt.gasUsed.toString()}`);

      const analysis = await analyzeBytecode(bytecode);

      console.log(`\n  📦 Bytecode Size: ${analysis.size} bytes`);
      console.log(`  🔢 Function Selectors Found: ${analysis.selectorCount}`);

      if (analysis.standards.length > 0) {
        console.log(`\n  📋 Detected Standards:`);
        for (const std of analysis.standards) {
          console.log(`     • ${std}`);
        }
      }

      if (analysis.capabilities.length > 0) {
        console.log(`\n  ⚙️  Capabilities & Features:`);
        for (const cap of analysis.capabilities) {
          console.log(`     • ${cap}`);
        }
      }

      if (analysis.selectors.length > 0) {
        console.log(`\n  🔧 Function Selectors:`);
        for (const sel of analysis.selectors) {
          const sig = sel.signature ?? "(unknown)";
          console.log(`     0x${sel.selector} → ${sig}`);
        }
      }

      // Top opcodes summary
      const sortedOps = Object.entries(analysis.opcodeStats)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 10);
      console.log(`\n  📊 Top Opcodes:`);
      for (const [name, count] of sortedOps) {
        console.log(`     ${name.padEnd(16)} ${count}`);
      }

      contracts.push({
        address: contractAddress,
        deployer: tx.from,
        txHash: tx.hash,
        blockNumber: blockNum,
        timestamp: block.timestamp,
        gasUsed: receipt.gasUsed.toString(),
        bytecodeSize: analysis.size,
        analysis,
      });
    }
  }

  // Summary
  console.log(`\n\n═══════════════════════════════════════════════════════`);
  console.log(`  Scan Complete`);
  console.log(`  Blocks Scanned: ${toBlock - fromBlock + 1}`);
  console.log(`  Contracts Found: ${contracts.length}`);
  console.log(`═══════════════════════════════════════════════════════\n`);

  // Write JSON output
  const output = {
    scan: {
      rpcUrl,
      fromBlock,
      toBlock,
      blocksScanned: toBlock - fromBlock + 1,
      contractsFound: contracts.length,
      timestamp: new Date().toISOString(),
    },
    contracts,
  };

  fs.writeFileSync(outputFile, JSON.stringify(output, null, 2));
  console.log(`Results written to ${outputFile}`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
