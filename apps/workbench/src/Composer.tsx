import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import { copy } from './shellCopy';
import { ArrowUpIcon } from './icons';

export interface ComposerProps {
  value: string;
  onChange(value: string): void;
  onSend(): void;
  placeholder: string;
  disabled: boolean;
  busy: boolean;
  inputRef: RefObject<HTMLTextAreaElement>;
}

export function Composer({ value, onChange, onSend, placeholder, disabled, busy, inputRef }: ComposerProps) {
  const composing = useRef(false);
  const localRef = useRef<HTMLTextAreaElement>(null);
  const ref = inputRef ?? localRef;
  const canSend = value.trim().length > 0 && !disabled && !busy;

  // 自动增高：最少 1 行，最多 8 行，超过后内部滚动（design.md §4.2）
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.overflowY = 'hidden';
    el.style.height = `${el.scrollHeight}px`;
    // 只有超过 8 行（max-height）才在框内滚动。行高带小数，高度取整后会剩不到 1px 的溢出，
    // 一直留着 overflow: auto 的话这条溢出足够让滚动条常驻。
    el.style.overflowY = el.scrollHeight > el.clientHeight ? 'auto' : 'hidden';
  }, [value, ref]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    // 中文输入法选字时的回车是“确认候选字”，不是发送
    if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    if (canSend) onSend();
  };

  return (
    <div className={`composer${disabled ? ' busy' : ''}`}>
      <textarea
        ref={ref}
        rows={1}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
        onKeyDown={onKeyDown}
      />
      <button className="send" disabled={!canSend} aria-label={copy.composer.send} onClick={onSend}>
        <ArrowUpIcon />
      </button>
    </div>
  );
}
