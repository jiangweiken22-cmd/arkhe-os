import { Shell } from './Shell';
import { useWorkbench } from './useWorkbench';

/**
 * P2 对话式外壳的入口。数据与动作都在 useWorkbench 里（快照 + 事件流 → buildThread），
 * Shell 只负责三栏布局、滚动跟随和浮层。原来的演示面板和 LivePanel 已删除。
 */
export function App() {
  return <Shell wb={useWorkbench()} />;
}
