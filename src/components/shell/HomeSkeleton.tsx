import { memo } from "react";

const slots = (count: number) => Array.from({ length: count }, (_, index) => index);

/**
 * 首页骨架屏：数据到达前按真实总览的外框占位，避免白屏和跳动。
 * 同一份标记也静态写在 index.html 里（JS 执行前就能看到），样式在那边的内联 boot-style；
 * 两处由 bootSkeleton.test.tsx 比对，改一处要同步另一处。
 * 独立打开与 Hub 内嵌两种布局都在标记里，由 <html data-embed> 切换。
 */
export const HomeSkeleton = memo(function HomeSkeleton() {
  return (
    <div className="sk-home" aria-hidden="true">
      <div className="sk-hero">
        <div className="sk-main">
          <i className="sk-pill" />
          <i className="sk-title" />
          <i className="sk-line" />
          <div className="sk-stats">
            {slots(6).map((slot) => (
              <div key={slot} className="sk-card">
                <i className="sk-line" />
                <i className="sk-title" />
              </div>
            ))}
          </div>
        </div>
        <div className="sk-card sk-domain">
          <i className="sk-title" />
          <div className="sk-inset" />
          <div className="sk-inset" />
        </div>
        <div className="sk-core" />
        <div className="sk-card sk-side">
          <i className="sk-title" />
          <div className="sk-inset" />
          <div className="sk-inset" />
        </div>
      </div>
      <div className="sk-cluster">
        <i className="sk-pill" />
        <i className="sk-title" />
        <i className="sk-line" />
        <div className="sk-nodes">
          {slots(3).map((slot) => (
            <div key={slot} className="sk-card">
              <i className="sk-title" />
              <i className="sk-line" />
              <div className="sk-inset" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});
