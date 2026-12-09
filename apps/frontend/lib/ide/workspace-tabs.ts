/**
 * Pure VS Code-style tab & split-pane state machine for the EviX Research IDE.
 * Supports single-click preview tabs (italic, replaced on next single-click),
 * double-click / explicit pinning, dirty dots, section anchors, and 50/50 split view.
 */

import type { VirtualFileKind } from './project-fs.ts';

export type IdeTabGroupId = 'primary' | 'secondary';

export type IdeTab = {
  path: string;
  name: string;
  kind: VirtualFileKind;
  preview: boolean;
  dirty?: boolean;
  anchor?: string;
  badge?: string;
};

export type IdeTabGroup = {
  id: IdeTabGroupId;
  tabs: IdeTab[];
  activePath: string | null;
};

export type IdeTabsState = {
  splitOpen: boolean;
  focusedGroup: IdeTabGroupId;
  primary: IdeTabGroup;
  secondary: IdeTabGroup;
};

export type OpenTabInput = {
  path: string;
  name: string;
  kind: VirtualFileKind;
  anchor?: string;
  badge?: string;
  dirty?: boolean;
};

export type OpenTabOptions = {
  pin?: boolean;
  group?: IdeTabGroupId;
};

export function createInitialTabsState(): IdeTabsState {
  return {
    splitOpen: false,
    focusedGroup: 'primary',
    primary: { id: 'primary', tabs: [], activePath: null },
    secondary: { id: 'secondary', tabs: [], activePath: null },
  };
}

function updateGroup(
  state: IdeTabsState,
  groupId: IdeTabGroupId,
  updater: (group: IdeTabGroup) => IdeTabGroup,
): IdeTabsState {
  return {
    ...state,
    [groupId]: updater(state[groupId]),
  };
}

export function openTab(
  state: IdeTabsState,
  input: OpenTabInput,
  options?: OpenTabOptions,
): IdeTabsState {
  const targetGroupId: IdeTabGroupId = options?.group ?? state.focusedGroup;
  const shouldPin = options?.pin === true;
  const target = state[targetGroupId];
  const existingIndex = target.tabs.findIndex(t => t.path === input.path);

  let nextTabs: IdeTab[];
  if (existingIndex >= 0) {
    nextTabs = target.tabs.map((tab, idx) =>
      idx === existingIndex
        ? {
            ...tab,
            name: input.name || tab.name,
            badge: input.badge ?? tab.badge,
            anchor: input.anchor !== undefined ? input.anchor : tab.anchor,
            preview: shouldPin ? false : tab.preview,
          }
        : tab,
    );
  } else {
    const newTab: IdeTab = {
      path: input.path,
      name: input.name,
      kind: input.kind,
      preview: !shouldPin,
      ...(input.anchor ? { anchor: input.anchor } : {}),
      ...(input.badge ? { badge: input.badge } : {}),
      ...(input.dirty ? { dirty: true } : {}),
    };

    if (!shouldPin) {
      const previewIndex = target.tabs.findIndex(t => t.preview);
      if (previewIndex >= 0) {
        nextTabs = target.tabs.map((tab, idx) => (idx === previewIndex ? newTab : tab));
      } else {
        nextTabs = [...target.tabs, newTab];
      }
    } else {
      nextTabs = [...target.tabs, newTab];
    }
  }

  return {
    ...state,
    splitOpen: targetGroupId === 'secondary' ? true : state.splitOpen,
    focusedGroup: targetGroupId,
    [targetGroupId]: {
      ...target,
      tabs: nextTabs,
      activePath: input.path,
    },
  };
}

export function pinTab(
  state: IdeTabsState,
  path: string,
  groupId?: IdeTabGroupId,
): IdeTabsState {
  const groups: IdeTabGroupId[] = groupId ? [groupId] : ['primary', 'secondary'];
  let next = state;
  for (const gid of groups) {
    next = updateGroup(next, gid, group => ({
      ...group,
      tabs: group.tabs.map(t => (t.path === path ? { ...t, preview: false } : t)),
    }));
  }
  return next;
}

export function closeTab(
  state: IdeTabsState,
  path: string,
  groupId?: IdeTabGroupId,
): IdeTabsState {
  const targetGroupId = groupId ?? state.focusedGroup;
  const target = state[targetGroupId];
  const idx = target.tabs.findIndex(t => t.path === path);
  if (idx < 0) return state;

  const remaining = target.tabs.filter((_, i) => i !== idx);
  let nextActive = target.activePath;
  if (target.activePath === path) {
    if (remaining.length === 0) {
      nextActive = null;
    } else {
      const fallbackIdx = Math.min(idx, remaining.length - 1);
      nextActive = remaining[fallbackIdx].path;
    }
  }

  const nextState: IdeTabsState = {
    ...state,
    [targetGroupId]: {
      ...target,
      tabs: remaining,
      activePath: nextActive,
    },
  };

  if (targetGroupId === 'secondary' && remaining.length === 0) {
    return {
      ...nextState,
      splitOpen: false,
      focusedGroup: 'primary',
    };
  }
  return nextState;
}

export function closeOtherTabs(
  state: IdeTabsState,
  keepPath: string,
  groupId?: IdeTabGroupId,
): IdeTabsState {
  const targetGroupId = groupId ?? state.focusedGroup;
  const target = state[targetGroupId];
  const kept = target.tabs.find(t => t.path === keepPath);
  if (!kept) return state;

  return {
    ...state,
    [targetGroupId]: {
      ...target,
      tabs: [kept],
      activePath: kept.path,
    },
  };
}

export function toggleSplitPane(
  state: IdeTabsState,
  seedTab?: OpenTabInput,
): IdeTabsState {
  if (state.splitOpen) {
    return {
      ...state,
      splitOpen: false,
      focusedGroup: 'primary',
    };
  }

  const existingSecondary = state.secondary;
  if (existingSecondary.tabs.length > 0) {
    return {
      ...state,
      splitOpen: true,
      focusedGroup: 'secondary',
    };
  }

  const activePrimary = state.primary.tabs.find(t => t.path === state.primary.activePath) ?? state.primary.tabs[0];
  const source = seedTab
    ? { ...seedTab, preview: false }
    : activePrimary
      ? { ...activePrimary, preview: false }
      : null;

  if (!source) {
    return {
      ...state,
      splitOpen: true,
      focusedGroup: 'secondary',
    };
  }

  return {
    ...state,
    splitOpen: true,
    focusedGroup: 'secondary',
    secondary: {
      id: 'secondary',
      tabs: [source],
      activePath: source.path,
    },
  };
}

export function focusGroup(state: IdeTabsState, groupId: IdeTabGroupId): IdeTabsState {
  if (groupId === 'secondary' && !state.splitOpen) return state;
  if (state.focusedGroup === groupId) return state;
  return {
    ...state,
    focusedGroup: groupId,
  };
}

export function markTabDirty(state: IdeTabsState, path: string, dirty: boolean): IdeTabsState {
  const updateList = (tabs: IdeTab[]) =>
    tabs.map(tab => (tab.path === path ? { ...tab, dirty, ...(dirty ? { preview: false } : {}) } : tab));
  return {
    ...state,
    primary: { ...state.primary, tabs: updateList(state.primary.tabs) },
    secondary: { ...state.secondary, tabs: updateList(state.secondary.tabs) },
  };
}

export function setTabAnchor(state: IdeTabsState, path: string, anchor: string): IdeTabsState {
  const updateList = (tabs: IdeTab[]) =>
    tabs.map(tab => (tab.path === path ? { ...tab, anchor } : tab));
  return {
    ...state,
    primary: { ...state.primary, tabs: updateList(state.primary.tabs) },
    secondary: { ...state.secondary, tabs: updateList(state.secondary.tabs) },
  };
}

export function syncTabNames(
  state: IdeTabsState,
  nameByPath: Readonly<Record<string, string>>,
): IdeTabsState {
  const sync = (tabs: IdeTab[]) =>
    tabs.map(tab => {
      const nextName = nameByPath[tab.path];
      return nextName && nextName !== tab.name ? { ...tab, name: nextName } : tab;
    });
  return {
    ...state,
    primary: { ...state.primary, tabs: sync(state.primary.tabs) },
    secondary: { ...state.secondary, tabs: sync(state.secondary.tabs) },
  };
}
