import { useState } from 'react';
import {
  buildBmcMarkdownSection,
  type BmcNineGridDiagnosis,
  type SessionKnowledgeBundle,
} from './bmcCanvas';
import { useAppPrefs } from './i18n';

export interface NotesTabProps {
  idea: string;
  note: string;
  onChange(next: string): void;
  bmc?: BmcNineGridDiagnosis | null;
  knowledge?: SessionKnowledgeBundle | null;
  hasVerdict: boolean;
  onExportFull?(): void;
  exporting?: boolean;
}

export function NotesTab({
  idea,
  note,
  onChange,
  bmc,
  knowledge = null,
  hasVerdict,
  onExportFull,
  exporting = false,
}: NotesTabProps) {
  const { isEn, t } = useAppPrefs();
  const [copied, setCopied] = useState(false);

  const generateOutline = () => {
    const lines: string[] = isEn
      ? [
          `## Thinking Notes: ${idea.slice(0, 48)}`,
          '',
          '### 1. What I agree with most',
          '- ',
          '',
          '### 2. Biggest risks & blind spots',
          ...(bmc?.cells
            .filter((c) => c.status === 'red' || c.status === 'blindspot')
            .slice(0, 3)
            .map((c) => `- **${c.title}**: ${c.status === 'blindspot' ? c.blindspotPrompt : c.summary}`) ?? ['- ']),
          '',
          '### 3. Next 48-hour steps',
          '- [ ] ',
          '',
        ]
      : [
          `## 思考备忘：${idea.slice(0, 36)}`,
          '',
          '### 1. 我当前最认同的点',
          '- ',
          '',
          '### 2. 我最担心的风险与盲点',
          ...(bmc?.cells
            .filter((c) => c.status === 'red' || c.status === 'blindspot')
            .slice(0, 3)
            .map((c) => `- **${c.title}**：${c.status === 'blindspot' ? c.blindspotPrompt : c.summary}`) ?? ['- ']),
          '',
          '### 3. 下一步 48 小时动作',
          '- [ ] ',
          '',
        ];
    const template = lines.join('\n');
    onChange(note.trim() ? `${note.trim()}\n\n${template}` : template);
  };

  const handleCopy = () => {
    void navigator.clipboard?.writeText(note).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  const handleDownloadNote = () => {
    if (hasVerdict && onExportFull) {
      onExportFull();
      return;
    }
    const md = isEn
      ? [
          '# ArkheOS Thinking Brief',
          '',
          `> Topic: ${idea}`,
          '',
          '## Notes',
          '',
          note.trim() || '_(No notes yet)_',
          '',
          ...(bmc ? [buildBmcMarkdownSection(bmc, knowledge), ''] : []),
        ].join('\n')
      : [
          '# 源策思考简报',
          '',
          `> 议题：${idea}`,
          '',
          '## 思考笔记',
          '',
          note.trim() || '_（暂未填写笔记）_',
          '',
          ...(bmc ? [buildBmcMarkdownSection(bmc, knowledge), ''] : []),
        ].join('\n');
    const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `arkhe-notes-${Date.now()}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  return (
    <div className="rp-notes">
      <div className="rp-notes-bar">
        <button type="button" className="btn ghost rp-btn-sm" onClick={generateOutline}>
          {t('生成结构化大纲', 'Insert outline')}
        </button>
        <button type="button" className="btn ghost rp-btn-sm" disabled={!note.trim()} onClick={handleCopy}>
          {copied ? t('已复制', 'Copied') : t('复制笔记', 'Copy')}
        </button>
        <button type="button" className="btn ghost rp-btn-sm" disabled={exporting} onClick={handleDownloadNote}>
          {hasVerdict ? t('导出完整思考包', 'Export full brief') : t('导出笔记 (.md)', 'Export (.md)')}
        </button>
      </div>
      <div className="meta">
        {t(
          '随手记下你的直觉或点对话里的「摘录进笔记」，自动按当前会话保存在本机。',
          'Jot down thoughts or clip advisor quotes here — auto-saved locally per topic.',
        )}
      </div>
      <textarea
        className="rp-notes-editor"
        aria-label={t('思考笔记编辑器', 'Thinking notes editor')}
        placeholder={t(
          '记录你的核心取舍、谈判底牌、或从左侧点击「摘录进笔记」一键收集专家观点…',
          'Write your key trade-offs, negotiation limits, or clip advisor points from the left…',
        )}
        value={note}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
