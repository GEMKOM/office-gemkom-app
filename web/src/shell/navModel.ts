import type { NavItem, NavTree } from '@/shell/navigationStructure';

// Pure helpers behind the rail and the drawer, mirroring components/navbar.js
// so both sides show the same menu while legacy and React pages coexist.

// /general/* paths that have a page (navbar.js BUILT_GENERAL_PAGES). Anything
// else under /general is a placeholder. Keep the two lists in sync until the
// legacy navbar is gone.
const BUILT_GENERAL_PAGES = [
  '/general/vacation',
  '/general/fason',
  '/general/department-requests',
  '/general/crane-requests',
  '/general/maintenance-requests',
  '/general/discussions',
  '/general/my-reports',
];

// Personal pages reached from the user menu instead of the section menus.
export const USER_MENU_PATHS = ['/general/discussions', '/general/my-reports', '/general/vacation/requests'];

// Entries kept in the menu tree (search, breadcrumbs, back links) but left off
// the rail: Onaylar is in the user menu, Günün Quizi on the home page.
export const OFF_MENU_PATHS = [...USER_MENU_PATHS, '/approvals', '/quiz'];

/**
 * The tree without these paths. A parent whose pages were all removed goes
 * too, rather than turning into a link of its own.
 */
export function withoutPaths(tree: NavTree, paths: readonly string[]): NavTree {
  const out: NavTree = {};
  for (const [path, item] of Object.entries(tree)) {
    if (paths.includes(path)) continue;
    if (!hasChildren(item)) {
      out[path] = item;
      continue;
    }
    const children = withoutPaths(item.children, paths);
    if (Object.keys(children).length > 0) out[path] = { ...item, children };
  }
  return out;
}

export function isUnbuiltGeneralPage(path: string): boolean {
  return path.startsWith('/general/') && !BUILT_GENERAL_PAGES.some((page) => path.startsWith(page));
}

export function hasChildren(item: NavItem): boolean {
  return Object.keys(item.children || {}).length > 0;
}

// A parent is active when the current path is it or any descendant: some
// entries hang under a parent they don't share a path prefix with (İSG under Genel).
export function isPathActive(path: string, item: NavItem, currentPath: string): boolean {
  const current = currentPath.length > 1 ? currentPath.replace(/\/$/, '') : currentPath;
  if (current === path || current.startsWith(path + '/')) return true;
  return Object.entries(item.children || {}).some(([childPath, child]) =>
    isPathActive(childPath, child, current),
  );
}

export type MenuRow =
  | { kind: 'label'; path: string; label: string; icon: string; depth: number }
  | { kind: 'link'; path: string; label: string; icon: string; depth: number };

/**
 * Whether the menus show this page under another entry of the same list
 * (NavItem.under). Only while that entry is there: when the user cannot open
 * it, the page stands on its own, with its full label.
 */
export function isListedUnder(item: NavItem, siblings: NavTree): boolean {
  return item.under !== undefined && item.under in siblings;
}

/** The label a menu row shows: the short one where the page sits under its entry. */
export function menuLabel(item: NavItem, siblings: NavTree): string {
  return isListedUnder(item, siblings) ? (item.shortLabel ?? item.label) : item.label;
}

/**
 * Flatten a submenu for a dropdown: sections with children become a label
 * followed by their (indented) pages, at any depth. A page listed under
 * another (NavItem.under) is a link one step in from it.
 */
export function flattenMenu(tree: NavTree, depth = 0): MenuRow[] {
  const rows: MenuRow[] = [];
  for (const [path, item] of Object.entries(tree)) {
    const at = isListedUnder(item, tree) ? depth + 1 : depth;
    const label = menuLabel(item, tree);
    if (hasChildren(item)) {
      rows.push({ kind: 'label', path, label, icon: item.icon, depth: at });
      rows.push(...flattenMenu(item.children, at + 1));
    } else {
      rows.push({ kind: 'link', path, label, icon: item.icon, depth: at });
    }
  }
  return rows;
}

export interface TrailStep {
  path: string;
  label: string;
}

/**
 * The chain of menu entries leading to the current page, outermost first
 * (Satış › Müşteriler). Follows the same rule as isPathActive, so pages that
 * hang under a parent with another prefix still get their parent.
 */
export function findTrail(tree: NavTree, currentPath: string): TrailStep[] {
  for (const [path, item] of Object.entries(tree)) {
    if (isPathActive(path, item, currentPath)) {
      return [{ path, label: item.label }, ...findTrail(item.children || {}, currentPath)];
    }
  }
  return [];
}

const trimSlash = (path: string) => (path.length > 1 ? path.replace(/\/$/, '') : path);

/**
 * The page one level up from the current one in the menu: the nearest entry
 * above it in the trail that `canOpen` accepts (skipping menu groups without a
 * page of their own). Undefined on a top-level page or one the menu does not place.
 */
export function findParent(
  tree: NavTree,
  currentPath: string,
  canOpen: (path: string) => boolean,
): TrailStep | undefined {
  const current = trimSlash(currentPath);
  const trail = findTrail(tree, current);
  for (let index = trail.length - 1; index >= 0; index--) {
    const step = trail[index]!;
    if (trimSlash(step.path) !== current && canOpen(step.path)) return step;
  }
  return undefined;
}
