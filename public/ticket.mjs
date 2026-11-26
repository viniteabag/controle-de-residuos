export function rowsFromItems(items) {
  const rows = [];
  const ordered = items.filter(item => item.str?.trim())
    .sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);
  for (const item of ordered) {
    const y = item.transform[5];
    const row = rows.at(-1);
    if (row && Math.abs(row.y - y) <= 2) row.items.push(item);
    else rows.push({ y, items: [item] });
  }
  return rows.map(row => row.items.sort((a, b) => a.transform[4] - b.transform[4])
    .map(item => item.str.trim()).join(' ')).join('\n');
}

function parseKg(value) {
  if (!value) return null;
  const normalized = value.includes(',') ? value.replaceAll('.', '').replace(',', '.') : value;
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount > 0 && amount < 1e12 ? amount : null;
}

export function parseTicket(text) {
  const numbers = [...text.matchAll(/\bPesagem\s+N[uú]mero\s*:\s*(\d{1,30})(?!\d)/giu)];
  const number = numbers.length === 1 ? numbers[0][1].replace(/^0+(?=\d)/, '') : null;
  const products = [...text.matchAll(/\bProduto\s*:[ \t]*([^\r\n\f]+)/giu)];
  const product = products.length === 1 ? products[0][1].trim() : null;
  const weight = String.raw`([0-9]{1,12}(?:\.[0-9]{3})*,[0-9]{1,3}|[0-9]{1,12}(?:\.[0-9]{1,3})?)\s*kg\b`;
  const net = [...text.matchAll(new RegExp(String.raw`\bPeso\s+L[ií]quido\s*:\s*` + weight, 'giu'))];
  const corrected = [...text.matchAll(new RegExp(String.raw`\bPeso\s+L[ií]quido\s+Corrigido\s*:\s*` + weight, 'giu'))];
  const kg = net.length === 1 ? parseKg(net[0][1]) : null;
  let reason = null;
  if (!number || !product || !kg) reason = 'Campos obrigatórios ausentes ou ambíguos.';
  else if (corrected.length > 1 || (corrected.length === 1 && parseKg(corrected[0][1]) !== kg)) {
    reason = 'Peso líquido e peso líquido corrigido divergem.';
  } else if (/Peso\s+L[ií]quido\s+Corrigido\s*:/iu.test(text) && corrected.length === 0) {
    reason = 'Peso líquido corrigido ilegível.';
  }
  return { number, product, kg, reason };
}
