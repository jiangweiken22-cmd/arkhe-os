/** 通道故障（超时 / 非零退出）。只有它计入熔断；门禁失败不经过本包。 */
export class ChannelError extends Error {
  constructor(readonly kind: 'timeout' | 'exit', message: string = kind) {
    super(message);
    this.name = 'ChannelError';
  }
}
