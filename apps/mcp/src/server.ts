import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ArkheHttpClient } from './client.js';
import { extractStopLoss, formatCny, formatProgress, formatVerdictMarkdown, sessionLink } from './format.js';

const CONFIRM_YES_RE = /^(?:对|对的|是的|是|确认|确定|好|好的|没问题|可以|ok|okay|yes|y|confirm)$/i;

function textResult(text: string) {
  return { content: [{ type: 'text' as const, text }] };
}

export function createArkheMcpServer(client: ArkheHttpClient): McpServer {
  const server = new McpServer({
    name: 'arkhe-os',
    version: '0.1.0',
  });

  server.tool(
    'start_decision',
    '发起一个新的源策（ArkheOS）多席位决策推演会话，立即返回会话 id 与第 1/5 问（不阻塞等待推演）。重要约束：后续调用 answer 时，回答必须是用户原话，宿主不得代答或改写；止损线和责任人必须由用户明确确认。',
    {
      idea: z.string().min(1).describe('用户要评估的原始点子或商业决策（必须为用户原话）'),
      edition: z.enum(['executive', 'spark']).optional().describe('版本：executive（成人版，默认）或 spark（少年版）'),
      locale: z.enum(['zh-CN', 'zh-TW', 'en-US']).optional().describe('语言：默认 zh-CN'),
    },
    async ({ idea, edition, locale }) => {
      const created = await client.createSession({ idea, edition, locale, source: 'mcp' });
      const snap = await client.getSession(created.id);
      const q1 = snap.questions[0] ?? snap.grill.nextQuestion ?? '';
      return textResult(
        [
          `会话已创建：${snap.id}`,
          `第 1/5 问：${q1}`,
          '（宿主：把上面的问题原样转给用户，拿到用户原话后再调用 answer(id, text)，不得代答或改写。）',
          `网页页面：${sessionLink(client.baseUrl, snap.id)}`,
        ].join('\n'),
      );
    },
  );

  server.tool(
    'answer',
    '提交用户对当前追问或确认项的回答，立即返回下一问、待确认的止损线/责任人，或在条件全部满足时自动启动推演并立即返回。重要约束：text 必须是用户原话，宿主不得代答或改写；止损线和责任人必须由用户明确确认。',
    {
      id: z.string().min(1).describe('start_decision 返回的会话 id'),
      text: z.string().min(1).describe('用户的原话回答，或用户明确确认的止损线金额 / 责任人姓名'),
    },
    async ({ id, text }) => {
      const raw = text.trim();
      let snap = await client.getSession(id);

      if (snap.state !== 'grilling') {
        const events = await client.getEvents(id);
        return textResult(formatProgress(snap, events, client.baseUrl));
      }

      // 阶段 1：5 道 Grill 追问
      if (snap.answers.length < 5) {
        await client.grill(id, { answer: raw });
        snap = await client.getSession(id);
        if (snap.answers.length < 5) {
          const nextIndex = snap.answers.length + 1;
          const nextQ = snap.questions[snap.answers.length] ?? snap.grill.nextQuestion ?? '';
          return textResult(
            [
              `已记录第 ${snap.answers.length}/5 问回答（当前信息完整度 ${Math.round(snap.grill.clarity * 100)}%）。`,
              `第 ${nextIndex}/5 问：${nextQ}`,
              '（宿主：向用户原样提问并原样传回用户回答。）',
            ].join('\n'),
          );
        }

        // 5 问答完：抽取止损线候选，要求用户明确确认（不得静默提交）
        const guess = extractStopLoss(snap.answers[4] ?? '');
        if (guess) {
          return textResult(
            [
              `5 问已答完（当前信息完整度 ${Math.round(snap.grill.clarity * 100)}%）。`,
              `待确认止损线：从第 5 问（“${guess.source}”）读到 ${formatCny(guess.amount)}。最多亏到这个数就停手，可以吗？`,
              '（宿主：让用户明确确认或给出具体金额后，再调用 answer(id, text)。）',
            ].join('\n'),
          );
        }
        return textResult(
          [
            `5 问已答完（当前信息完整度 ${Math.round(snap.grill.clarity * 100)}%）。`,
            '第 5 问里没看到具体止损金额：这件事最多能亏多少钱就必须停手？',
            '（宿主：让用户给出具体金额后再调用 answer(id, text)。）',
          ].join('\n'),
        );
      }

      // 阶段 2：用户确认止损线
      if (snap.stopLossCny <= 0) {
        let amount: number | null = null;
        const parsed = extractStopLoss(raw);
        if (parsed) {
          amount = parsed.amount;
        } else if (CONFIRM_YES_RE.test(raw)) {
          const guess = extractStopLoss(snap.answers[4] ?? '');
          if (guess) amount = guess.amount;
        }
        if (!amount || amount <= 0) {
          return textResult(
            [
              '没读到有效的止损金额，请直接给一个具体数字（例如 20000 或 5万）。',
              '（宿主：拿到用户给出的金额后再调用 answer(id, text)。）',
            ].join('\n'),
          );
        }
        await client.grill(id, { stopLossCny: amount });
        return textResult(
          [
            `止损线已锁定为 ${formatCny(amount)}。`,
            '待确认责任人：这件事由谁一人全职负责？请填具体姓名，不能写“老板兼管”或“待定”。',
            '（宿主：拿到用户确认的负责人姓名后再调用 answer(id, text)。）',
          ].join('\n'),
        );
      }

      // 阶段 3：用户确认责任人
      if (!snap.owner || snap.grill.blockerCodes.includes('owner')) {
        await client.grill(id, { owner: raw });
        snap = await client.getSession(id);
        if (snap.grill.blockerCodes.includes('owner')) {
          const idx = snap.grill.blockerCodes.indexOf('owner');
          const reason = snap.grill.blockers[idx] ?? '请填一个具体姓名：这件事由他一人全职负责，不能写“老板兼管”，也不能空着。';
          return textResult(
            [
              `责任人未通过校验：${reason}`,
              '（宿主：让用户重新指定具体负责人后再调用 answer(id, text)。）',
            ].join('\n'),
          );
        }
        if (snap.grill.blockerCodes.length > 0) {
          return textResult(
            [
              '还差几项关键信息，暂时不能开始：',
              ...snap.grill.blockers.map((b) => `- ${b}`),
              '（宿主：请调用 start_decision 重新发起，并让用户对每道问题补充具体事实与数字。）',
            ].join('\n'),
          );
        }
        await client.run(id);
        return textResult(
          [
            `信息已齐（信息完整度 ${Math.round(snap.grill.clarity * 100)}%，止损线 ${formatCny(snap.stopLossCny)}，负责人 ${snap.owner}），已启动 9 位成员推演（预计约 5 分钟）。`,
            '（宿主：本工具已立即返回，请稍后轮询 get_result(id) 获取最新进度或最终裁决卡。）',
            `网页页面：${sessionLink(client.baseUrl, id)}`,
          ].join('\n'),
        );
      }

      // 阶段 4：止损与责任人已填但信息完整度不足
      if (snap.grill.blockerCodes.length > 0) {
        return textResult(
          [
            '还差几项关键信息，暂时不能开始：',
            ...snap.grill.blockers.map((b) => `- ${b}`),
            '（宿主：请调用 start_decision 重新发起，并让用户补充更充分的回答。）',
          ].join('\n'),
        );
      }

      await client.run(id);
      return textResult(
        [
          `已启动会话 ${id} 的推演。`,
          '（宿主：请稍后轮询 get_result(id) 获取进度与最终裁决卡。）',
          `网页页面：${sessionLink(client.baseUrl, id)}`,
        ].join('\n'),
      );
    },
  );

  server.tool(
    'get_result',
    '立即查询推演会话的当前进度或最终 Markdown 裁决卡（不阻塞等待）。未完成时返回当前发言席位与进度；完成后返回与网页裁决卡一致的 Markdown 裁决卡并附网页外壳链接。',
    {
      id: z.string().min(1).describe('start_decision 返回的会话 id'),
    },
    async ({ id }) => {
      const snap = await client.getSession(id);
      const records = await client.getEvents(id);
      const verdictRecord = [...records].reverse().find((r) => r.ev.type === 'verdict');
      if (verdictRecord && verdictRecord.ev.type === 'verdict') {
        return textResult(formatVerdictMarkdown(snap, verdictRecord.ev.order, verdictRecord.ev.audit, client.baseUrl));
      }
      return textResult(formatProgress(snap, records, client.baseUrl));
    },
  );

  return server;
}
