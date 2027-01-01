export interface PartnerInvoiceInput {
  partnerId: string;
  partnerLegalName: string;
  periodMonth: string; // YYYY-MM
  avodSharePaise: number;
  svodPoolSharePaise: number;
  tvodSharePaise: number;
  usesByosStorage: boolean;
  byosBonusBps?: number; // default 500 (+5%)
  tdsRateBps?: number; // default 1000 (10%)
  gstRegistered?: boolean;
  gstin?: string | null;
  gstRateBps?: number; // default 1800 (18%)
}

export interface PartnerInvoiceResult {
  invoiceNumber: string;
  periodMonth: string;
  partnerId: string;
  partnerLegalName: string;
  baseGrossPaise: number;
  byosBonusPaise: number;
  totalGrossPaise: number;
  gstPaise: number;
  tdsPaise: number;
  netPayablePaise: number;
  gstin: string | null;
}

export function generatePartnerInvoice(input: PartnerInvoiceInput): PartnerInvoiceResult {
  const byosBonusBps = input.byosBonusBps ?? 500;
  const tdsRateBps = input.tdsRateBps ?? 1000;
  const gstRateBps = input.gstRateBps ?? 1800;

  const baseGrossPaise = input.avodSharePaise + input.svodPoolSharePaise + input.tvodSharePaise;
  const byosBonusPaise = input.usesByosStorage
    ? Math.floor((baseGrossPaise * byosBonusBps) / 10000)
    : 0;
  const totalGrossPaise = baseGrossPaise + byosBonusPaise;
  const gstPaise = input.gstRegistered ? Math.floor((totalGrossPaise * gstRateBps) / 10000) : 0;
  const tdsPaise = Math.floor((totalGrossPaise * tdsRateBps) / 10000);
  const netPayablePaise = totalGrossPaise + gstPaise - tdsPaise;

  const shortPartner = input.partnerId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase();
  const compactPeriod = input.periodMonth.replace('-', '');
  const invoiceNumber = `HS-INV-${compactPeriod}-${shortPartner}`;

  return {
    invoiceNumber,
    periodMonth: input.periodMonth,
    partnerId: input.partnerId,
    partnerLegalName: input.partnerLegalName,
    baseGrossPaise,
    byosBonusPaise,
    totalGrossPaise,
    gstPaise,
    tdsPaise,
    netPayablePaise,
    gstin: input.gstin || null,
  };
}

export function exportAuditRowsToCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
  const escape = (val: unknown): string => {
    const str = val === null || val === undefined ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const headerLine = headers.map(escape).join(',');
  const bodyLines = rows.map((row) => headers.map((h) => escape(row[h])).join(','));
  return [headerLine, ...bodyLines].join('\n');
}
