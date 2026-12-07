import type { FrontierPoint, Holding, ProjectionResult } from './types';
import { formatCurrency, formatPercent } from './math/projection';

export interface ExportBundle {
  timestamp: string;
  holdings: Holding[];
  selected: FrontierPoint | null;
  envelope: FrontierPoint[];
  projection: ProjectionResult | null;
  inputs: {
    initialAmount: number;
    monthlyContribution: number;
    horizonYears: number;
  };
}

export function downloadJson(bundle: ExportBundle, filename = 'ef-talaivaa-export.json') {
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function printReport(bundle: ExportBundle) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const marginX = 48;
  let y = 56;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('Efficient Frontier Report', marginX, y);
  y += 22;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(90);
  doc.text(`Generated ${new Date(bundle.timestamp).toLocaleString()}`, marginX, y);
  doc.setTextColor(0);
  y += 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Universe', marginX, y);
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  for (const h of bundle.holdings) {
    doc.text(
      `${h.yahoo_symbol.padEnd(6)}  E[r] ${formatPercent(h.expected_return)}   σ ${formatPercent(h.ann_volatility)}   ρ ${h.corr_vs_spy.toFixed(2)}`,
      marginX,
      y
    );
    y += 13;
    if (y > 720) { doc.addPage(); y = 56; }
  }

  y += 8;
  if (bundle.selected) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    doc.text('Selected Portfolio', marginX, y); y += 14;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    const s = bundle.selected;
    doc.text(
      `E[r] ${formatPercent(s.r)}   σ ${formatPercent(s.sigma)}   Sharpe ${s.sharpe.toFixed(2)}`,
      marginX, y
    );
    y += 14;
    for (let i = 0; i < s.w.length; i++) {
      if (s.w[i] < 0.001) continue;
      doc.text(
        `  ${bundle.holdings[i].yahoo_symbol.padEnd(6)}  ${formatPercent(s.w[i], 1)}`,
        marginX, y
      );
      y += 12;
      if (y > 720) { doc.addPage(); y = 56; }
    }
  }

  if (bundle.projection) {
    y += 10;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    doc.text('Projection', marginX, y); y += 14;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    doc.text(
      `Initial ${formatCurrency(bundle.inputs.initialAmount)}   Monthly ${formatCurrency(bundle.inputs.monthlyContribution)}   Horizon ${bundle.inputs.horizonYears}y`,
      marginX, y
    );
    y += 14;
    const f = bundle.projection.finalStats;
    doc.text(`Total contributed: ${formatCurrency(f.totalContributed)}`, marginX, y); y += 12;
    doc.text(`Expected (deterministic): ${formatCurrency(f.expected)}`, marginX, y); y += 12;
    doc.text(`Median (p50): ${formatCurrency(f.p50)}`, marginX, y); y += 12;
    doc.text(`p10 – p90: ${formatCurrency(f.p10)} – ${formatCurrency(f.p90)}`, marginX, y); y += 12;
  }

  doc.save('ef-talaivaa-report.pdf');
}
