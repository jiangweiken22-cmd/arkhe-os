import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import type { ModelChannelBinding, SeatSpec } from '@arkhe/shared-contracts';
import { copy } from './shellCopy';
import { ArrowUpIcon } from './icons';
import {
  applyMentionCompletion,
  buildMentionCandidates,
  detectActiveMention,
  detectActiveSlash,
  filterMentionCandidates,
  filterSlashCommands,
  parseSlashCommand,
  type ParsedSlashCommand,
  type SlashCommandDef,
} from './orcaWorkbench';

export interface ComposerProps {
  value: string;
  onChange(value: string): void;
  onSend(): void;
  placeholder: string;
  disabled: boolean;
  busy: boolean;
  inputRef: RefObject<HTMLTextAreaElement>;
  inSession?: boolean;
  seats?: readonly SeatSpec[];
  bindings?: readonly ModelChannelBinding[];
  onSlashCommand?(cmd: ParsedSlashCommand): void;
}

export function Composer({
  value,
  onChange,
  onSend,
  placeholder,
  disabled,
  busy,
  inputRef,
  inSession = false,
  seats,
  bindings,
  onSlashCommand,
}: ComposerProps) {
  const composing = useRef(false);
  const localRef = useRef<HTMLTextAreaElement>(null);
  const ref = inputRef ?? localRef;
  const [cursorPos, setCursorPos] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [userNavigated, setUserNavigated] = useState(false);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const canSend = value.trim().length > 0 && !disabled && !busy;

  const candidates = useMemo(() => buildMentionCandidates(seats, bindings), [seats, bindings]);
  const mentionMatch = useMemo(
    () => (inSession && !disabled ? detectActiveMention(value, cursorPos) : null),
    [inSession, disabled, value, cursorPos],
  );
  const slashMatch = useMemo(
    () => (inSession && !disabled ? detectActiveSlash(value, cursorPos) : null),
    [inSession, disabled, value, cursorPos],
  );

  const mentionList = useMemo(
    () => (mentionMatch ? filterMentionCandidates(candidates, mentionMatch.query) : []),
    [candidates, mentionMatch],
  );
  const slashList = useMemo(
    () => (slashMatch ? filterSlashCommands(slashMatch.query) : []),
    [slashMatch],
  );

  const activeKey = mentionMatch
    ? `m:${mentionMatch.start}:${mentionMatch.query}`
    : slashMatch
      ? `s:${slashMatch.start}:${slashMatch.query}`
      : null;

  const showMentionMenu = Boolean(mentionMatch && mentionList.length > 0 && dismissedKey !== activeKey);
  const showSlashMenu = Boolean(!showMentionMenu && slashMatch && slashList.length > 0 && dismissedKey !== activeKey);

  useEffect(() => {
    setActiveIndex(0);
    setUserNavigated(false);
  }, [activeKey]);

  // 自动增高：最少 1 行，最多 8 行，超过后内部滚动（design.md §4.2）
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.overflowY = 'hidden';
    el.style.height = `${el.scrollHeight}px`;
    el.style.overflowY = el.scrollHeight > el.clientHeight ? 'auto' : 'hidden';
  }, [value, ref]);

  const syncCursor = () => {
    const el = ref.current;
    if (!el) return;
    setCursorPos(el.selectionStart ?? value.length);
  };

  const selectMention = (label: string) => {
    const res = applyMentionCompletion(value, cursorPos, label);
    onChange(res.value);
    setCursorPos(res.cursor);
    setDismissedKey(null);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (el) {
        el.focus();
        el.setSelectionRange(res.cursor, res.cursor);
      }
    });
  };

  const selectSlash = (def: SlashCommandDef, executeImmediate: boolean) => {
    if (executeImmediate && !def.requiresArg && onSlashCommand) {
      onChange('');
      setCursorPos(0);
      setDismissedKey(null);
      onSlashCommand({ id: def.id, cmd: def.cmd, arg: '' });
      return;
    }
    const next = `${def.cmd} `;
    onChange(next);
    setCursorPos(next.length);
    setDismissedKey(null);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (el) {
        el.focus();
        el.setSelectionRange(next.length, next.length);
      }
    });
  };

  const submitCurrent = () => {
    if (!canSend) return;
    if (inSession && onSlashCommand) {
      const parsedSlash = parseSlashCommand(value);
      if (parsedSlash) {
        const def = slashList.find((c) => c.id === parsedSlash.id);
        if (def?.requiresArg && !parsedSlash.arg) {
          selectSlash(def, false);
          return;
        }
        onChange('');
        setCursorPos(0);
        onSlashCommand(parsedSlash);
        return;
      }
    }
    onSend();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229) return;

    if (showMentionMenu) {
      const len = mentionList.length;
      const idx = ((activeIndex % len) + len) % len;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % len);
        setUserNavigated(true);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => (i - 1 + len) % len);
        setUserNavigated(true);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDismissedKey(activeKey);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        selectMention(mentionList[idx].label);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        const isOnlyIncompleteMention = mentionMatch && value.slice(mentionMatch.end).trim().length === 0;
        if (userNavigated || isOnlyIncompleteMention) {
          e.preventDefault();
          selectMention(mentionList[idx].label);
          return;
        }
      }
    }

    if (showSlashMenu) {
      const len = slashList.length;
      const idx = ((activeIndex % len) + len) % len;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % len);
        setUserNavigated(true);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => (i - 1 + len) % len);
        setUserNavigated(true);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDismissedKey(activeKey);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        selectSlash(slashList[idx], false);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const exact = parseSlashCommand(value);
        if (exact && !userNavigated) {
          const def = slashList.find((c) => c.id === exact.id);
          if (def?.requiresArg && !exact.arg) {
            selectSlash(def, false);
          } else {
            onChange('');
            setCursorPos(0);
            onSlashCommand?.(exact);
          }
        } else {
          selectSlash(slashList[idx], true);
        }
        return;
      }
    }

    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    submitCurrent();
  };

  const triggerPrefix = (prefix: '@' | '/') => {
    if (disabled) return;
    const next = prefix === '/' ? '/' : value.trim().length > 0 ? `${value.trimEnd()} @` : '@';
    onChange(next);
    setCursorPos(next.length);
    setDismissedKey(null);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (el) {
        el.focus();
        el.setSelectionRange(next.length, next.length);
      }
    });
  };

  return (
    <div className="composer-shell">
      {showMentionMenu && (
        <div className="orca-mention-menu" role="listbox" aria-label="点名群内专家">
          <div className="orca-menu-head">
            <span>点名专家实时回应</span>
            <span className="meta">↑↓ 选择 · Tab/回车补全</span>
          </div>
          {mentionList.map((item, idx) => {
            const selected = idx === activeIndex % mentionList.length;
            return (
              <button
                type="button"
                role="option"
                aria-selected={selected}
                key={item.id}
                className={`orca-menu-item${selected ? ' on' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectMention(item.label);
                }}
              >
                <span className="orca-menu-primary">@{item.label}</span>
                <span className="orca-menu-badge">{item.badge}</span>
              </button>
            );
          })}
        </div>
      )}

      {showSlashMenu && (
        <div className="orca-slash-menu" role="listbox" aria-label="快捷斜杠指令">
          <div className="orca-menu-head">
            <span>工作台快捷指令</span>
            <span className="meta">回车执行 · Tab 补全</span>
          </div>
          {slashList.map((item, idx) => {
            const selected = idx === activeIndex % slashList.length;
            return (
              <button
                type="button"
                role="option"
                aria-selected={selected}
                key={item.id}
                className={`orca-menu-item${selected ? ' on' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectSlash(item, true);
                }}
              >
                <span className="orca-menu-cmd">{item.usage}</span>
                <span className="orca-menu-desc">{item.description}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className={`composer${disabled ? ' busy' : ''}`}>
        <textarea
          ref={ref}
          rows={1}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(e) => {
            onChange(e.target.value);
            setCursorPos(e.target.selectionStart ?? e.target.value.length);
            setDismissedKey(null);
          }}
          onSelect={syncCursor}
          onClick={syncCursor}
          onKeyUp={syncCursor}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={onKeyDown}
        />
        <button className="send" disabled={!canSend} aria-label={copy.composer.send} onClick={submitCurrent}>
          <ArrowUpIcon />
        </button>
      </div>

      {inSession && !disabled && (
        <div className="composer-quick-hints">
          <div className="composer-quick-pills">
            <button
              type="button"
              className="composer-hint-pill"
              onClick={() => triggerPrefix('@')}
            >
              @点名专家
            </button>
            <button
              type="button"
              className="composer-hint-pill"
              onClick={() => triggerPrefix('/')}
            >
              /斜杠指令
            </button>
          </div>
          <span className="composer-shortcut-tip">⌘K 快速跳转 · Enter 发送</span>
        </div>
      )}
    </div>
  );
}
