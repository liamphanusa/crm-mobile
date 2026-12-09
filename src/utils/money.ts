// Tiền Mỹ dùng chung: en-US, USD, không lẻ → $850,000. Giá trị rỗng/không hợp lệ hiện $0.
export function formatUSD(value: number | string | null | undefined): string {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return '$0';
  const digits = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${n < 0 ? '-' : ''}$${digits}`;
}
