// Gom toàn bộ chữ hiển thị của cây react-test-renderer (chỉ đi theo children, bỏ qua props —
// props của FlatList/RefreshControl chứa tham chiếu vòng nên JSON.stringify(toJSON()) không dùng được).
type Node = { children?: (Node | string)[] | null } | string | null;

export function textOf(json: unknown): string {
  const out: string[] = [];
  const walk = (n: Node | Node[]): void => {
    if (n == null) return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (typeof n === 'string') return void out.push(n);
    n.children?.forEach(walk);
  };
  walk(json as Node);
  return out.join(' ');
}
