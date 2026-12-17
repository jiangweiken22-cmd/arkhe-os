import test from 'node:test';
import assert from 'node:assert/strict';
import type { RoomParticipant, SeatSpec } from '@arkhe/shared-contracts';
import {
  buildMixedMentionCandidates,
  filterMixedMentionCandidates,
  parseMixedMentionCommand,
} from './mixedMention.js';

const SEATS: SeatSpec[] = [
  { id: 'steward', name: '总管' },
  { id: 'ceo', name: '掌舵人' },
  { id: 'cost_analyst', name: '管钱的人' },
  { id: 'legal_ip', name: '看合同的人' },
  { id: 'guest:twin-zhou', name: '老周分身' },
];

const PARTICIPANTS: RoomParticipant[] = [
  {
    id: 'host-1',
    sessionId: 's-1',
    displayName: '阿杰',
    roleTitle: '房主',
    role: 'host',
    permission: 'speak',
    joinedAt: 1,
    lastSeenAt: 1,
    online: true,
  },
  {
    id: 'guest-2',
    sessionId: 's-1',
    displayName: '老周',
    roleTitle: '技术合伙人',
    role: 'guest_human',
    permission: 'speak',
    joinedAt: 2,
    lastSeenAt: 2,
    online: true,
  },
];

test('M3.3 多真人 + AI 顾问 + 合伙人分身 @混编候选与解析', () => {
  const candidates = buildMixedMentionCandidates(SEATS, undefined, PARTICIPANTS);
  assert.ok(candidates.some((c) => c.kind === 'human' && c.label === '老周'));
  assert.ok(candidates.some((c) => c.kind === 'ai' && c.id === 'cost_analyst'));
  assert.ok(candidates.some((c) => c.kind === 'twin' && c.id === 'guest:twin-zhou'));

  // 过滤 @老 同时出现真人和分身，方便区分
  const hits = filterMixedMentionCandidates(candidates, '老周');
  assert.equal(hits.length, 2);
  assert.equal(hits[0].kind, 'human');
  assert.equal(hits[1].kind, 'twin');

  // 纯点名真人：不混入 AI 席位
  const humanOnly = parseMixedMentionCommand('@老周 帮我核一下研发工期', SEATS, PARTICIPANTS);
  assert.equal(humanOnly.isMention, true);
  assert.deepEqual(humanOnly.targetHumanIds, ['guest-2']);
  assert.deepEqual(humanOnly.targetSeats, []);

  // 真人 + AI 顾问混编点名
  const mixed = parseMixedMentionCommand('@老周 @管钱的人 这个 90 天账期能不能接？', SEATS, PARTICIPANTS);
  assert.equal(mixed.isMention, true);
  assert.deepEqual(mixed.targetHumanIds, ['guest-2']);
  assert.deepEqual(mixed.targetSeats, ['cost_analyst']);

  // @所有人 同时拉起全部真人与最多 3 位 AI 顾问
  const all = parseMixedMentionCommand('@所有人 一起看下这份新报价单', SEATS, PARTICIPANTS);
  assert.equal(all.isAllMixed, true);
  assert.equal(all.targetHumanIds.length, 2);
  assert.equal(all.targetSeats.length, 3);
});
