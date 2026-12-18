import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import type {
  DataFeedAttachment,
  ModelChannelBinding,
  RoomParticipant,
  SeatSpec,
} from '@arkhe/shared-contracts';
import { getCopy } from './shellCopy';
import { ArrowUpIcon } from './icons';
import {
  applyMentionCompletion,
  detectActiveMention,
  detectActiveSlash,
  filterSlashCommands,
  parseSlashCommand,
  type ParsedSlashCommand,
  type SlashCommandDef,
} from './orcaWorkbench';
import { buildMixedMentionCandidates, filterMixedMentionCandidates } from './mixedMention';
import { useAppPrefs } from './i18n';

const ACCEPTED_FILE_TYPES = '.pdf,.xlsx,.xls,.csv,.tsv,.txt';

export interface ComposerProps {
  value: string;
  onChange(value: string): void;
  onSend(): void;
  placeholder: string;
  disabled: boolean;
  busy: boolean;
  inputRef: RefObject<HTMLTextAreaElement>;
  inSession?: boolean;
  readOnlyNotice?: string | null;
  seats?: readonly SeatSpec[];
  bindings?: readonly ModelChannelBinding[];
  onSlashCommand?(cmd: ParsedSlashCommand): void;
  participants?: readonly RoomParticipant[];
  attachments?: readonly DataFeedAttachment[];
  onUploadFile?(file: File): Promise<void>;
  onRemoveAttachment?(fileId: string): void;
  uploadingFile?: boolean;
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
  readOnlyNotice = null,
  seats,
  bindings,
  onSlashCommand,
  participants,
  attachments = [],
  onUploadFile,
  onRemoveAttachment,
  uploadingFile = false,
}: ComposerProps) {
  const { locale, t } = useAppPrefs();
  const c = getCopy(locale);

  const composing = useRef(false);
  const localRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? localRef;
  const [cursorPos, setCursorPos] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [userNavigated, setUserNavigated] = useState(false);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const canSend = value.trim().length > 0 && !disabled && !busy;

  const candidates = useMemo(
    () => buildMixedMentionCandidates(seats, bindings, participants, locale),
    [seats, bindings, participants, locale],
  );
  const mentionMatch = useMemo(
    () => (inSession && !disabled ? detectActiveMention(value, cursorPos) : null),
    [inSession, disabled, value, cursorPos],
  );
  const slashMatch = useMemo(
    () => (inSession && !disabled ? detectActiveSlash(value, cursorPos) : null),
    [inSession, disabled, value, cursorPos],
  );

  const mentionList = useMemo(
    () => (mentionMatch ? filterMixedMentionCandidates(candidates, mentionMatch.query) : []),
    [candidates, mentionMatch],
  );
  const slashList = useMemo(
    () => (slashMatch ? filterSlashCommands(slashMatch.query, locale) : []),
    [slashMatch, locale],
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

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    if (!onUploadFile) {
      setFileError(
        t(
          '当前页面尚未开启本地文件读取，请先进入一场讨论后再拖入文件',
          'Start or open a discussion before attaching local files.',
        ),
      );
      return;
    }
    setFileError(null);
    for (const file of Array.from(fileList)) {
      try {
        await onUploadFile(file);
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        setFileError(t(`「${file.name}」读取失败：${msg}`, `Could not read "${file.name}": ${msg}`));
        break;
      }
    }
  };

  const onFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    void handleFiles(files).finally(() => {
      if (fileInputRef.current) fileInputRef.current.value = '';
    });
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!inSession || disabled || !onUploadFile) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!dragOver) setDragOver(true);
  };

  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragOver(false);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (!inSession || disabled) return;
    void handleFiles(e.dataTransfer.files);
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
        const def = slashList.find((item) => item.id === parsedSlash.id);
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
          const def = slashList.find((item) => item.id === exact.id);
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

  const showAttachBtn = inSession && Boolean(onUploadFile) && !readOnlyNotice;

  return (
    <div
      className={`composer-shell${dragOver ? ' is-dragover' : ''}`}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {readOnlyNotice && (
        <div className="composer-readonly-banner" role="status">
          {readOnlyNotice}
        </div>
      )}

      {showMentionMenu && (
        <div className="orca-mention-menu" role="listbox" aria-label={t('点名在场真人或顾问', 'Mention a teammate or advisor')}>
          <div className="orca-menu-head">
            <span>{t('点名真人队友或顾问回应', 'Mention a teammate or advisor')}</span>
            <span className="meta">{t('↑↓ 选择 · Tab/回车补全', '↑↓ Pick · Tab/Enter')}</span>
          </div>
          {mentionList.map((item, idx) => {
            const selected = idx === activeIndex % mentionList.length;
            return (
              <button
                type="button"
                role="option"
                aria-selected={selected}
                key={`${item.kind}:${item.id}`}
                className={`orca-menu-item${selected ? ' on' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectMention(item.label);
                }}
              >
                <span className="orca-menu-primary">@{item.label}</span>
                <span className={`orca-menu-badge kind-${item.kind}`}>{item.badge}</span>
              </button>
            );
          })}
        </div>
      )}

      {showSlashMenu && (
        <div className="orca-slash-menu" role="listbox" aria-label={t('快捷斜杠指令', 'Slash commands')}>
          <div className="orca-menu-head">
            <span>{t('工作台快捷指令', 'Quick commands')}</span>
            <span className="meta">{t('回车执行 · Tab 补全', 'Enter run · Tab fill')}</span>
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

      {attachments.length > 0 && (
        <div className="m33-feed-strip" aria-label={t('已喂入的本地数据文件', 'Attached local files')}>
          {attachments.map((att) => (
            <div className="m33-feed-chip" key={att.id} title={att.summary}>
              <span className="m33-feed-type">{att.fileType.toUpperCase()}</span>
              <span className="m33-feed-name">{att.fileName}</span>
              <span className="m33-feed-meta">{att.summary}</span>
              {onRemoveAttachment && (
                <button
                  type="button"
                  className="m33-feed-del"
                  aria-label={t(`移除文件 ${att.fileName}`, `Remove ${att.fileName}`)}
                  onClick={() => onRemoveAttachment(att.id)}
                >
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {fileError && (
        <div className="m33-feed-error" role="alert">
          <span>{fileError}</span>
          <button type="button" className="rp-link-btn" onClick={() => setFileError(null)}>
            {t('知道了', 'Got it')}
          </button>
        </div>
      )}

      {dragOver && (
        <div className="m33-drop-banner">
          {t(
            '松手即可在本机读取 PDF / Excel / CSV 里的真实数字（文件不出本机）',
            'Drop to read real numbers from PDF / Excel / CSV locally (files stay on your machine)',
          )}
        </div>
      )}

      <div className={`composer${disabled ? ' busy' : ''}`}>
        {showAttachBtn && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_FILE_TYPES}
              multiple
              hidden
              onChange={onFileInputChange}
            />
            <button
              type="button"
              className="m33-clip-btn"
              disabled={disabled || uploadingFile}
              aria-label={t('喂入本地 PDF、Excel 或 CSV 文件', 'Attach local PDF, Excel, or CSV')}
              title={t(
                '点这里或把本地 PDF / Excel / CSV 拖进来，只在本机读取数字，绝不外发',
                'Click or drop PDF / Excel / CSV to parse numbers locally',
              )}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploadingFile ? (
                <span className="spin" aria-hidden="true" />
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                </svg>
              )}
            </button>
          </>
        )}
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
        <button className="send" disabled={!canSend} aria-label={c.composer.send} onClick={submitCurrent}>
          <ArrowUpIcon />
        </button>
      </div>

      {inSession && !disabled && (
        <div className="composer-quick-hints">
          <div className="composer-quick-pills">
            <button type="button" className="composer-hint-pill" onClick={() => triggerPrefix('@')}>
              {t('@点名真人或顾问', '@Mention teammate or advisor')}
            </button>
            <button type="button" className="composer-hint-pill" onClick={() => triggerPrefix('/')}>
              {t('/斜杠指令', '/Commands')}
            </button>
            {showAttachBtn && (
              <button
                type="button"
                className="composer-hint-pill"
                disabled={uploadingFile}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploadingFile ? t('本机读取中…', 'Reading…') : t('喂本地表格 / PDF', 'Attach table / PDF')}
              </button>
            )}
          </div>
          <span className="composer-shortcut-tip">{t('⌘K 快速跳转 · Enter 发送', '⌘K Jump · Enter Send')}</span>
        </div>
      )}
    </div>
  );
}
