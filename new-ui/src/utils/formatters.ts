import type { CaseResult, CaseStatus } from '../types/forensics';

export function formatRawAmount(
  rawValue: string | number | bigint,
  decimals: number,
  asset?: string,
  maxFractionDigits = 4
): string {
  const safeDecimals = Math.max(0, Math.min(36, Math.floor(decimals || 0)));
  let rawBig: bigint;
  try {
    if (typeof rawValue === 'bigint') {
      rawBig = rawValue;
    } else if (typeof rawValue === 'number') {
      rawBig = BigInt(Math.trunc(rawValue));
    } else {
      const cleaned = String(rawValue ?? '0').trim();
      if (!/^-?\d+$/.test(cleaned)) {
        return asset ? `${rawValue} ${asset}` : String(rawValue);
      }
      rawBig = BigInt(cleaned);
    }
  } catch {
    return asset ? `${rawValue} ${asset}` : String(rawValue);
  }

  const negative = rawBig < 0n;
  const abs = negative ? -rawBig : rawBig;
  const divisor = 10n ** BigInt(safeDecimals);
  const whole = abs / divisor;
  const frac = abs % divisor;

  const wholeFormatted = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  let fracStr = '';
  if (safeDecimals > 0 && frac > 0n) {
    const padded = frac.toString().padStart(safeDecimals, '0');
    const sliced = padded.slice(0, maxFractionDigits).replace(/0+$/, '');
    if (sliced.length > 0) {
      fracStr = `.${sliced}`;
    }
  }

  const sign = negative ? '-' : '';
  const numStr = `${sign}${wholeFormatted}${fracStr}`;
  const assetLabel = asset && asset.length > 14 ? truncateHex(asset, 6, 4) : asset;
  return assetLabel ? `${numStr} ${assetLabel}` : numStr;
}

export function truncateHex(value: string, head = 6, tail = 4): string {
  if (!value) return '';
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function isTransactionHash(input: string): boolean {
  const trimmed = input.trim();
  if (/^0x[a-fA-F0-9]{64}$/.test(trimmed)) return true;
  // TRON / non-0x 64-char hex txid
  if (/^[a-fA-F0-9]{64}$/.test(trimmed)) return true;
  return false;
}

export function formatUtcTimestamp(unixSeconds: number): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return 'Unknown';
  const ms = unixSeconds > 1e12 ? unixSeconds : unixSeconds * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function formatCoverageLabel(coverage: CaseResult['coverage']): string {
  return coverage === 'complete_within_scope'
    ? 'Complete within scope'
    : 'Partial coverage';
}

export function formatStatusLabel(status: CaseStatus): string {
  switch (status) {
    case 'queued':
      return 'Queued';
    case 'running':
      return 'Running';
    case 'partial':
      return 'Partial';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status;
  }
}

export interface DerivedKpis {
  tracedPrincipal: string;
  walletsExamined: number;
  observedTransfers: number;
  exitsCount: number;
  boundariesCount: number;
  coverageText: string;
}

export function deriveCaseKpis(result: CaseResult | null | undefined): DerivedKpis {
  if (!result) {
    return {
      tracedPrincipal: '—',
      walletsExamined: 0,
      observedTransfers: 0,
      exitsCount: 0,
      boundariesCount: 0,
      coverageText: 'No trace data',
    };
  }
  return {
    tracedPrincipal: formatRawAmount(result.principal_raw, result.decimals, result.chain ? result.asset : result.asset),
    walletsExamined: result.nodes.length,
    observedTransfers: result.edges.length,
    exitsCount: result.exits.length,
    boundariesCount: result.boundaries.length,
    coverageText: formatCoverageLabel(result.coverage),
  };
}
