const btnScan       = document.getElementById('btnScan');
const btnIcon       = document.getElementById('btnIcon');
const btnLabel      = document.getElementById('btnLabel');
const btnCopy       = document.getElementById('btnCopy');
const progressWrap  = document.getElementById('progressWrap');
const progressBar   = document.getElementById('progressBar');
const progressText  = document.getElementById('progressText');
const progressPct   = document.getElementById('progressPct');
const statsRow      = document.getElementById('statsRow');
const statTotal     = document.getElementById('statTotal');
const statOk        = document.getElementById('statOk');
const statBroken    = document.getElementById('statBroken');
const resultWrap    = document.getElementById('resultWrap');
const resultTitle   = document.getElementById('resultTitle');
const resultList    = document.getElementById('resultList');
const banner        = document.getElementById('banner');
const selectorInput = document.getElementById('selectorInput');

let lastBroken = [];

function showBanner(msg) {
  banner.innerHTML = msg;
  banner.style.display = 'block';
}

function hideBanner() {
  banner.style.display = 'none';
}

function setProgress(done, total) {
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  progressBar.style.width = pct + '%';
  progressPct.textContent = pct + '%';
  progressText.textContent = `Checking ${done} / ${total} links…`;
}

function reset() {
  hideBanner();
  resultWrap.style.display   = 'none';
  statsRow.style.display     = 'none';
  progressWrap.style.display = 'none';
  resultList.innerHTML       = '';
  lastBroken                 = [];
  setProgress(0, 0);
}

function renderResults(broken, total, corsErrors) {
  const okCount = total - broken.length - corsErrors;

  statTotal.textContent  = total;
  statOk.textContent     = Math.max(0, okCount);
  statBroken.textContent = broken.length;
  statsRow.style.display = 'grid';

  if (corsErrors > 0) {
    showBanner(
      `⚠️ <strong>${corsErrors}</strong> link(s) skipped — server blocked the request (CORS / network error). ` +
      `These are not counted in results.`
    );
  }

  resultTitle.textContent = broken.length > 0
    ? `Broken Links (${broken.length})`
    : 'Results';

  resultWrap.style.display = 'block';

  if (broken.length === 0) {
    resultList.innerHTML = `
      <div class="empty-state">
        <div class="icon">✅</div>
        <p>No 404 errors found!</p>
        <small>All ${okCount} reachable links returned OK</small>
      </div>`;
    return;
  }

  broken.forEach(({ url, status }) => {
    const div = document.createElement('div');
    div.className = 'result-item';
    div.innerHTML = `
      <span class="result-badge">${status}</span>
      <div class="result-url"><a href="${url}" target="_blank" title="${url}">${url}</a></div>`;
    resultList.appendChild(div);
  });
}

btnCopy.addEventListener('click', () => {
  if (!lastBroken.length) return;
  const text = lastBroken.map(b => `[${b.status}] ${b.url}`).join('\n');
  navigator.clipboard.writeText(text).then(() => {
    btnCopy.textContent = '✅ Copied!';
    setTimeout(() => (btnCopy.textContent = '📋 Copy All'), 2000);
  });
});

btnScan.addEventListener('click', async () => {
  reset();
  btnScan.disabled     = true;
  btnIcon.textContent  = '⏳';
  btnLabel.textContent = 'Scanning…';
  progressWrap.style.display = 'block';
  progressText.textContent   = 'Collecting links…';

  const selector = selectorInput.value.trim() || null;

  // ── Step 1: collect links from the active tab ──
  let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  let links = [];
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (sel) => {
        let anchors;
        if (sel) {
          // Try to treat selector as a container, falling back to direct anchor match
          const containers = document.querySelectorAll(sel);
          if (containers.length > 0) {
            anchors = [];
            containers.forEach(el => {
              if (el.tagName === 'A' && el.href) {
                anchors.push(el);
              } else {
                el.querySelectorAll('a[href]').forEach(a => anchors.push(a));
              }
            });
          } else {
            anchors = Array.from(document.querySelectorAll('a[href]'));
          }
        } else {
          anchors = Array.from(document.querySelectorAll('a[href]'));
        }
        return anchors
          .map(a => a.href)
          .filter(href => href.startsWith('http'));
      },
      args: [selector]
    });
    // Deduplicate
    links = [...new Set(results[0].result)];
  } catch (e) {
    showBanner('❌ Cannot access this page. Try refreshing the tab and reopening the extension.');
    resetButton();
    progressWrap.style.display = 'none';
    return;
  }

  if (links.length === 0) {
    showBanner(
      selector
        ? `⚠️ No links found matching selector: <code>${selector}</code>`
        : '⚠️ No links found on this page.'
    );
    resetButton();
    progressWrap.style.display = 'none';
    return;
  }

  // ── Step 2: check links via background service worker ──
  const broken      = [];
  let done          = 0;
  let corsErrors    = 0;
  const CONCURRENCY = 8;
  let queueIdx      = 0;
  let active        = 0;

  setProgress(0, links.length);

  await new Promise((resolve) => {
    function runNext() {
      while (active < CONCURRENCY && queueIdx < links.length) {
        const url = links[queueIdx++];
        active++;

        chrome.runtime.sendMessage({ action: 'checkUrl', url }, (resp) => {
          done++;
          setProgress(done, links.length);

          if (resp && (resp.status === 404 || resp.status === 410)) {
            broken.push({ url, status: resp.status });
          } else if (!resp || resp.error) {
            corsErrors++;
          }

          active--;
          if (done === links.length) resolve();
          else runNext();
        });
      }
    }
    runNext();
  });

  lastBroken = broken;
  progressWrap.style.display = 'none';
  renderResults(broken, links.length, corsErrors);
  resetButton();
});

function resetButton() {
  btnScan.disabled     = false;
  btnIcon.textContent  = '🔄';
  btnLabel.textContent = 'Scan Again';
}
