/**
 * Compatibility regressions for Antigravity Desktop v2.39.0:
 * 1. Settings Search: clicking `<li role="option">` in `settings-search-results`, pressing Enter
 *    in `settings-search-input`, or switching screens externally (`Option+Cmd+,`) closes the
 *    Anti-Claude UI Enhancements pane; active search hides injected nav & protects search results.
 * 2. Redesigned Sidebar Pinned Workspaces: rows with `data-sidebar-section-id="pinned"` or
 *    `data-sidebar-row-folder-id` are never mis-hidden by `claudeUxHideSidebarProjects`.
 * 3. Redesigned Sidebar `Customize Sidebar`: passive default `filterBy: ['scheduled', 'plugins']`
 *    keeps unified Recents active, while switching to `groupBy: 'status'`, `archivedOnly`,
 *    `lastActivity !== 'any'`, or active narrowing filters yields the full native list.
 * 4. Sidebar `#ag-recent-row-menu` exposes native `Fork` (`forkConversation`) for non-archived
 *    conversations and navigates to the newly forked conversation.
 * 5. Personal Gemini API Key (`BYOK`) state renders an API-billing notice in the Quota Popover.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let JSDOM = null;
try {
  JSDOM = createRequire(import.meta.url)('jsdom').JSDOM;
} catch {}
const skipDom = JSDOM ? false : 'jsdom not installed';

function sleep(ms = 40) {
  return new Promise((r) => setTimeout(r, ms));
}

function bootCustomJs(html, modules = {}, beforeEval = null) {
  const customJsSrc = fs.readFileSync(path.join(REPO, 'user', 'custom.js'), 'utf8');
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
    runScripts: 'outside-only',
    url: 'https://127.0.0.1:61999/'
  });
  const { window } = dom;
  const doc = window.document;
  window.requestAnimationFrame = (fn) => setTimeout(() => fn(Date.now()), 0);
  window.cancelAnimationFrame = (id) => clearTimeout(id);
  window.ctx = { dict: {}, modules: { i18n: false, ...modules }, onCleanup: () => {} };
  if (typeof beforeEval === 'function') beforeEval(window, doc);
  window.eval(customJsSrc);
  return { dom, window, doc };
}

test('[v2.39 Settings Search] clicking result option, pressing Enter, and external nav switch close Claude UX pane', { skip: skipDom }, async () => {
  const html = `
    <div id="root">
      <div data-split-root="true">
        <div>
          <div data-testid="settings-sidebar">
            <div class="overflow-y-auto">
              <div>
                <input data-settings-search="true" data-testid="settings-search-input" value="" />
                <ul data-testid="settings-search-results" role="listbox" hidden>
                  <li role="option" data-testid="result-models">Models</li>
                </ul>
              </div>
              <div class="px-4"><h1>Settings</h1></div>
              <div class="flex flex-col gap-0.5">
                <div class="relative group/nav-item mx-2">
                  <button type="button" data-testid="settings-nav-item-Appearance" class="bg-sidebar-secondary">Appearance</button>
                </div>
                <div class="relative group/nav-item mx-2">
                  <button type="button" data-testid="settings-nav-item-Models" class="hover:bg-sidebar-muted">Models</button>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div>
          <div id="native-settings-right"><div id="native-appearance-screen">Appearance body</div></div>
        </div>
      </div>
    </div>`;

  const { dom, window, doc } = bootCustomJs(html);
  try {
    await sleep(60);
    const claudeBtn = doc.querySelector('button[data-testid="settings-nav-item-ClaudeUX"]');
    assert.ok(claudeBtn, 'Claude UX nav button should mount after Appearance');

    // 1. Open Claude UX pane, then click a <li role="option"> inside settings-search-results
    claudeBtn.click();
    await sleep(30);
    const pane = doc.getElementById('ag-claude-ux-settings-panel');
    assert.ok(pane && !pane.hidden, 'Claude UX settings pane should be visible');

    const sb = doc.querySelector('[data-testid="settings-sidebar"]');
    const searchInput = doc.querySelector('[data-testid="settings-search-input"]');
    const resultsList = doc.querySelector('[data-testid="settings-search-results"]');
    const resultOpt = doc.querySelector('[data-testid="result-models"]');

    searchInput.value = 'Models';
    resultsList.hidden = false;
    searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    await sleep(50);
    assert.equal(sb.getAttribute('data-ag-settings-searching'), '1', 'active search should tag sidebar');
    assert.equal(doc.getElementById('ag-claude-ux-settings-nav').hidden, true, 'injected nav should hide during search');

    resultOpt.click();
    await sleep(30);
    assert.equal(pane.hidden, true, 'clicking <li role="option"> search result must close Claude UX pane');

    // Clear search and verify injected nav restores
    searchInput.value = '';
    resultsList.hidden = true;
    resultsList.setAttribute('hidden', '');
    searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    await sleep(60);
    assert.equal(sb.hasAttribute('data-ag-settings-searching'), false);
    assert.equal(doc.getElementById('ag-claude-ux-settings-nav').hidden, false);

    // 2. Open pane again, press Enter in search input -> closes pane
    claudeBtn.click();
    await sleep(30);
    assert.equal(pane.hidden, false);
    searchInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await sleep(30);
    assert.equal(pane.hidden, true, 'pressing Enter in settings-search-input must close Claude UX pane');

    // 3. Open pane again, simulate Option+Cmd+, switching native active nav item externally -> closes pane
    claudeBtn.click();
    await sleep(30);
    assert.equal(pane.hidden, false);
    doc.querySelector('button[data-testid="settings-nav-item-Appearance"]').classList.remove('bg-sidebar-secondary');
    doc.querySelector('button[data-testid="settings-nav-item-Models"]').classList.add('bg-sidebar-secondary');
    await sleep(140);
    assert.equal(pane.hidden, true, 'external native settings screen switch must close Claude UX pane');
  } finally {
    try { window.__agClaudeUxDispose(); } catch {}
    dom.window.close();
  }
});

test('[v2.39 Sidebar] keeps Pinned workspaces visible and yields native list on Customize Sidebar custom views', { skip: skipDom }, async () => {
  const html = `
    <div id="root">
      <div class="sidebar-shell">
        <div class="sidebar-list-wrap">
          <div data-testid="conversation-list-sidebar">
            <div style="height: 600px;">
              <div data-index="0" data-sidebar-section-drop-id="pinned" style="transform: translateY(0px); height: 24px;">
                <div data-testid="section-header"><div data-testid="pinned-section-header">Pinned</div></div>
              </div>
              <div data-index="1" data-sidebar-section-id="pinned" data-sidebar-row-folder-id="proj-pinned-1" style="transform: translateY(24px); height: 34px;">
                <button data-testid="project-header">Pinned Workspace</button>
              </div>
              <div data-index="2" data-sidebar-section-id="pinned" data-sidebar-row-folder-id="proj-pinned-1" data-sidebar-row-id="conv-pinned-child" style="transform: translateY(58px); height: 33px;">
                <div data-testid="conversation-row-sidebar">Child chat in pinned workspace</div>
              </div>
              <div data-index="3" data-sidebar-section-drop-id="main-section-header" style="transform: translateY(91px); height: 24px;">
                <div data-testid="section-header"><span>Projects</span><button data-testid="sidebar-add-project-button">+</button></div>
              </div>
              <div data-index="4" data-sidebar-section-id="proj-2" data-sidebar-row-id="conv-regular" style="transform: translateY(115px); height: 33px;">
                <div data-testid="conversation-row-sidebar">Regular project chat</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`;

  const customizeProps = {
    groupBy: 'project',
    filterBy: ['scheduled', 'plugins'],
    lastActivity: 'any',
    archivedOnly: false,
    inboxMode: null
  };
  let forkedPayload = null;
  let navigatedTarget = null;
  const mockStore = {
    getState: () => ({
      trajectorySummaries: {
        summaries: {
          'conv-regular': {
            summary: 'Regular project chat',
            stepCount: 3,
            lastModifiedTime: { seconds: Math.floor(Date.now() / 1000) - 60 },
            annotations: { pinned: false, archived: false },
            trajectoryMetadata: { projectId: 'proj-2' }
          }
        }
      },
      sidebarProjects: { projects: [{ id: 'proj-2', name: 'DemoProj' }] }
    }),
    subscribe: () => () => {}
  };
  const mockActions = {
    updateConversationAnnotations: async () => {},
    deleteCascadeTrajectory: async () => {},
    forkConversation: async (payload) => {
      forkedPayload = payload;
      return { newCascadeId: 'conv-forked-99' };
    }
  };
  const mockRouter = {
    state: { location: { pathname: '/c/conv-regular' } },
    navigate: (arg) => {
      navigatedTarget = arg;
    }
  };

  const { dom, window, doc } = bootCustomJs(
    html,
    { claudeUxHideSidebarProjects: true, claudeUxFolderStatus: true, claudeUxProjects: false },
    (_win, d) => {
      const sb = d.querySelector('[data-testid="conversation-list-sidebar"]');
      const z5dFiber = { memoizedProps: customizeProps, child: null, sibling: null };
      const parentFiber = {
        memoizedProps: {
          sidebarStore: mockStore,
          sidebarActions: mockActions,
          sidebarRouter: mockRouter
        },
        child: z5dFiber,
        return: null
      };
      sb.__reactFiber$v239 = { memoizedProps: {}, return: parentFiber };
      sb.firstElementChild.__reactFiber$v239 = { memoizedProps: {}, return: parentFiber };
    }
  );

  try {
    await sleep(80);
    // 1. Default Customize Sidebar state (groupBy: project, filterBy: ['scheduled', 'plugins']) keeps unified Recents active
    //    and preserves Pinned workspace + child row while hiding Projects below cutIdx
    const pinnedWs = doc.querySelector('[data-index="1"]');
    const pinnedChild = doc.querySelector('[data-index="2"]');
    const regularRow = doc.querySelector('[data-index="4"]');
    assert.equal(pinnedWs.hasAttribute('data-ag-sb-hide-proj'), false, 'pinned workspace row must stay visible');
    assert.equal(pinnedChild.hasAttribute('data-ag-sb-hide-proj'), false, 'child row in pinned workspace must stay visible');
    assert.equal(regularRow.getAttribute('data-ag-sb-hide-proj'), '1', 'non-pinned Projects rows stay hidden in unified mode');

    const recentSec = doc.getElementById('ag-claude-recent-section');
    assert.ok(recentSec, 'unified Recents section should be mounted');

    // 2. Open recent row kebab menu and invoke Fork
    const moreBtn = recentSec.querySelector('[data-ag-recent-menu]');
    assert.ok(moreBtn, 'recent row should have more menu button');
    moreBtn.click();
    await sleep(30);
    const forkBtn = doc.querySelector('#ag-recent-row-menu [data-ag-rm-act="fork"]');
    assert.ok(forkBtn, 'recent row menu should include Fork button when forkConversation is available');
    forkBtn.click();
    await sleep(40);
    assert.equal(forkedPayload && forkedPayload.sourceCascadeId, 'conv-regular');
    assert.equal(forkedPayload && forkedPayload.targetForkWorkspace, 1);
    assert.equal(navigatedTarget && navigatedTarget.to, '/c/$cascadeId');
    assert.equal(navigatedTarget && navigatedTarget.params && navigatedTarget.params.cascadeId, 'conv-forked-99');

    // 3. Switch Customize Sidebar to status grouping -> yields full native sidebar & removes unified Recents
    customizeProps.groupBy = 'status';
    const statusHdr = doc.createElement('div');
    statusHdr.setAttribute('data-index', '5');
    statusHdr.innerHTML = '<div data-testid="section-header">In Progress</div>';
    doc.querySelector('[data-testid="conversation-list-sidebar"]').firstElementChild.appendChild(statusHdr);
    await sleep(140);
    assert.equal(regularRow.hasAttribute('data-ag-sb-hide-proj'), false, 'status grouping must unhide native sidebar rows');
    assert.equal(doc.getElementById('ag-claude-recent-section'), null, 'unified Recents must step aside during status grouping');
  } finally {
    try { window.__agClaudeUxDispose(); } catch {}
    dom.window.close();
  }
});

test('[v2.39 BYOK] quota popover displays personal Gemini API Key billing notice when BYOK is active', { skip: skipDom }, async () => {
  const html = `
    <div id="root">
      <div data-testid="conversation-list-sidebar"><div></div></div>
      <div id="antigravity.agentSidePanelInputBox">
        <div class="flex min-w-0 flex-1 items-center">
          <div><button type="button" data-testid="model-selector-trigger">Gemini 4 Neon High</button></div>
        </div>
      </div>
    </div>`;

  const mockStore = {
    getState: () => ({
      trajectorySummaries: { summaries: {} },
      geminiApiKeyApi: {
        queries: {
          'getGeminiApiKeyStatus(all)': {
            status: 'fulfilled',
            data: { isActive: true, keySuffix: '9a2f' }
          }
        }
      }
    }),
    subscribe: () => () => {}
  };

  const { dom, window, doc } = bootCustomJs(
    html,
    { claudeUxContextRing: true, claudeUxHideSidebarProjects: false },
    (_win, d) => {
      const sb = d.querySelector('[data-testid="conversation-list-sidebar"]');
      sb.__reactFiber$v239 = {
        memoizedProps: { sidebarStore: mockStore },
        return: null
      };
    }
  );

  try {
    await sleep(80);
    const ring = doc.getElementById('ag-claude-ctx-ring');
    assert.ok(ring, 'context ring should mount');
    ring.click();
    await sleep(40);
    const note = doc.querySelector('#ag-claude-quota-popover .ag-qp-byok-note');
    assert.ok(note, 'quota popover should show personal Gemini API Key notice');
    assert.match(note.textContent, /Personal Gemini API Key|个人 Gemini API Key/);
  } finally {
    try { window.__agClaudeUxDispose(); } catch {}
    dom.window.close();
  }
});
