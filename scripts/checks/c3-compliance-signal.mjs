#!/usr/bin/env node
/**
 * C3 · 上游授权信号漂移检测（最有价值的一条）
 *
 * 为什么需要它：
 *   本项目的合规性完全建立在 iFixit 的一纸 Content-Signal 上
 *   （search=yes, ai-input=yes, ai-train=no）。
 *   如果 iFixit 哪天改成 ai-input=no，我们的 MCP 立即不再合规 ——
 *   这不是「以后再说」，而是必须当天知道。
 *
 * 判定（fail-closed）：退出码非 0 即 FAIL。
 *   1. 必须能读到 robots.txt
 *   2. 必须存在 Content-Signal
 *   3. ai-input 必须为 yes（RAG 取数）—— 这是本项目的生命线
 *   4. search 必须为 yes（建索引）
 *   5. ai-train 必须为 no（我们从不训练，但要确认上游仍是 no，
 *      若变成 yes 也不影响我们，只是记录）
 */

const UA = 'repairkit-compliance-check/0.1';
const URL_ = 'https://www.ifixit.com/robots.txt';

function fail(msg) {
  console.error(`❌ C3 FAIL: ${msg}`);
  process.exit(1);
}
function ok(msg) {
  console.log(`✅ ${msg}`);
}

async function main() {
  let txt;
  try {
    const res = await fetch(URL_, { headers: { 'User-Agent': UA } });
    if (!res.ok) fail(`robots.txt HTTP ${res.status}`);
    txt = await res.text();
  } catch (e) {
    fail(`无法获取 robots.txt: ${e.message}`);
  }

  const m = txt.match(/Content-Signal:\s*(.+)/i);
  if (!m) fail('robots.txt 中没有 Content-Signal —— 上游策略已变，需人工复核');

  const sig = m[1].toLowerCase();
  console.log(`   当前 Content-Signal: ${m[1].trim()}`);

  const get = (k) => {
    const g = sig.match(new RegExp(`${k}\\s*=\\s*(\\w+)`));
    return g ? g[1] : null;
  };

  const aiInput = get('ai-input');
  const search = get('search');
  const aiTrain = get('ai-train');

  if (aiInput !== 'yes')
    fail(
      `ai-input=${aiInput ?? '未声明'} —— RAG 取数不再被明文允许！` +
        `本项目必须立即停止分发或转为申请授权 (api@ifixit.com)`
    );
  ok(`ai-input=yes（RAG 实时取数允许）`);

  if (search !== 'yes')
    fail(`search=${search ?? '未声明'} —— 建检索索引不再被明文允许，需复核索引策略`);
  ok(`search=yes（建索引允许）`);

  ok(`ai-train=${aiTrain ?? '未声明'}（本项目不训练，仅记录）`);

  // 额外的红线：/guide/embed/ 被 Disallow，我们不该调用
  if (/Disallow:\s*\/guide\/embed\//i.test(txt)) {
    ok('/guide/embed/ 仍被 Disallow —— 本项目未使用该路径');
  }

  console.log('\n✅ C3 PASS — 授权前提仍成立');
}

main();
