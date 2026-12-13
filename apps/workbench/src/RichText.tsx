import { Fragment } from 'react';
import { maskLabel } from './shellCopy';

const SPLIT = /(\[(?:EMAIL|ID|PHONE|AMOUNT|ORG|PERSON)_\d+\])/;

/**
 * 模型和服务端来的文字。服务端在 seat.done / verdict 之前已还原占位符，
 * 残留的（thread-spec.md §6.4）显示成“某金额”这类小块，不露出方括号。
 */
export function RichText({ text }: { text: string }) {
  const parts = text.split(SPLIT);
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <span className="mask" key={i}>
            {maskLabel(part)}
          </span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}
