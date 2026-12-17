// The ancestor sub-graph of every concept in a report. name is null for concepts the
// model's CDB has no name for (older reports stored the CUI as the name instead).
export type ConceptHierarchy = Record<string, { name: string | null, parents: string[] }>

export type StatsExample = Record<string, unknown> & { cui?: string, start?: number }

export interface ConceptRow {
  cui: string
  concept_name?: string
  concept_count?: number
  value?: unknown
  tps?: number
  fps?: number
  fns?: number
  tp_examples?: unknown
  fp_examples?: unknown
  fn_examples?: unknown
  [key: string]: unknown
}

export interface GroupCandidate {
  cui: string
  name: string
  named: boolean
  members: string[]
}

export function conceptName (hierarchy: ConceptHierarchy | null, cui: string): string | null {
  const name = hierarchy && hierarchy[cui] && hierarchy[cui].name
  return name && name !== cui ? name : null
}

// Returns a function that gives the set of a concept and all its ancestors.
export function ancestorLookup (hierarchy: ConceptHierarchy) {
  const cache = new Map<string, Set<string>>()
  return function ancestorsOf (cui: string): Set<string> {
    const cached = cache.get(cui)
    if (cached) return cached
    const seen = new Set([cui])
    const stack = [cui]
    while (stack.length) {
      const node = hierarchy[stack.pop() as string]
      for (const parent of (node && node.parents) || []) {
        if (!seen.has(parent)) {
          seen.add(parent)
          stack.push(parent)
        }
      }
    }
    cache.set(cui, seen)
    return seen
  }
}

// Concepts that two or more report concepts roll up into, most specific (fewest members) first.
export function groupCandidates (items: ConceptRow[], hierarchy: ConceptHierarchy | null): GroupCandidate[] {
  if (!hierarchy || !items || !items.length) return []
  const ancestorsOf = ancestorLookup(hierarchy)
  const members = new Map<string, string[]>()
  const cuis = [...new Set(items.map(item => item.cui))]
  cuis.forEach(cui => {
    ancestorsOf(cui).forEach(ancestor => {
      const list = members.get(ancestor) || []
      list.push(cui)
      members.set(ancestor, list)
    })
  })
  return [...members.entries()]
    .filter(([, memberCuis]) => memberCuis.length > 1)
    .map(([cui, memberCuis]) => {
      const name = conceptName(hierarchy, cui)
      return { cui, name: name || cui, named: name !== null, members: memberCuis }
    })
    .sort((a, b) => a.members.length - b.members.length || a.name.localeCompare(b.name))
}

// Map each concept to the selected group it rolls up into. When several selected groups
// contain a concept, the most general one wins, so a broader grouping always absorbs narrower ones.
export function resolveGroups (cuis: string[], hierarchy: ConceptHierarchy | null, groupCuis: string[]) {
  const assignment = new Map<string, string>()
  if (!hierarchy || !groupCuis || !groupCuis.length) return assignment
  const ancestorsOf = ancestorLookup(hierarchy)
  const selected = [...new Set(groupCuis)]
  const coverage = new Map(selected.map(g => [g, cuis.filter(cui => ancestorsOf(cui).has(g)).length]))
  cuis.forEach(cui => {
    const ancestors = ancestorsOf(cui)
    const containing = selected.filter(g => ancestors.has(g))
    if (!containing.length) return
    const broadest = containing
      .filter(g => !containing.some(other => other !== g && ancestorsOf(g).has(other)))
      .sort((a, b) => (coverage.get(b) || 0) - (coverage.get(a) || 0) || a.localeCompare(b))
    assignment.set(cui, broadest[0])
  })
  return assignment
}

// Examples carry either legacy spaced keys ("document id") or snake_case keys (document_id).
function spanKey (example: StatsExample) {
  return [
    example.project_id ?? example['project id'],
    example.document_id ?? example['document id'],
    example.start
  ].join('|')
}

function asList<T> (value: unknown): T[] {
  if (Array.isArray(value)) return value
  if (value && typeof value === 'object') return [value as T]
  return []
}

function prf (tps: number, fps: number, fns: number) {
  const prec = tps + fps > 0 ? tps / (tps + fps) : 0
  const rec = tps + fns > 0 ? tps / (tps + fns) : 0
  const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0
  return { cui_prec: prec, cui_rec: rec, cui_f1: f1 }
}

function sum (rows: ConceptRow[], field: 'tps' | 'fps' | 'fns' | 'concept_count') {
  return rows.reduce((acc, row) => acc + (Number(row[field]) || 0), 0)
}

function buildGroupRow (groupCui: string, hierarchy: ConceptHierarchy,
                        members: ConceptRow[], fpOnlyMembers: ConceptRow[]): ConceptRow {
  const tpExamples = members.flatMap(row => asList<StatsExample>(row.tp_examples))
  const fnExamples = members.flatMap(row => asList<StatsExample>(row.fn_examples))
  const fpExamples = [...members, ...fpOnlyMembers].flatMap(row => asList<StatsExample>(row.fp_examples))

  // MedCAT matches gold and predicted annotations on start offset and CUI. A gold annotation
  // and a prediction at the same span with different CUIs in this group now count as a match.
  const unmatchedFps = new Map<string, StatsExample[]>()
  fpExamples.forEach(example => {
    const key = spanKey(example)
    const list = unmatchedFps.get(key) || []
    list.push(example)
    unmatchedFps.set(key, list)
  })
  const hierarchyMatches: StatsExample[] = []
  const remainingFns: StatsExample[] = []
  fnExamples.forEach(fn => {
    const fp = unmatchedFps.get(spanKey(fn))?.shift()
    if (fp) {
      hierarchyMatches.push({ ...fp, gold_cui: fn.cui, hierarchy_match: true })
    } else {
      remainingFns.push(fn)
    }
  })
  const remainingFps = [...unmatchedFps.values()].flat()

  const paired = hierarchyMatches.length
  const tps = sum(members, 'tps') + paired
  const fns = sum(members, 'fns') - paired
  const fps = sum(members, 'fps') + sum(fpOnlyMembers, 'fps') - paired

  const variations = new Set(members.flatMap(row => asList<unknown>(row.value).map(value => String(value))))
  const conceptCount = sum(members, 'concept_count')

  return {
    cui: groupCui,
    concept_name: conceptName(hierarchy, groupCui) || groupCui,
    is_group: true,
    grouped_concepts: [...members, ...fpOnlyMembers].map(row => ({
      cui: row.cui,
      concept_name: row.concept_name,
      annotated: members.includes(row)
    })),
    hierarchy_matches: paired,
    concept_count: conceptCount,
    value: [...variations],
    variations: variations.size,
    count_variations_ratio: variations.size ? Math.round((conceptCount / variations.size) * 1000) / 1000 : 0,
    tps,
    fns,
    fps,
    ...prf(tps, fps, fns),
    tp_examples: [...tpExamples, ...hierarchyMatches],
    fn_examples: remainingFns,
    fp_examples: remainingFps
  }
}

// Re-scores the concept summary with the selected hierarchy groups merged into single rows.
// Concepts outside every selected group are returned unchanged.
export function groupConceptSummary (items: ConceptRow[], fpOnlyItems: ConceptRow[] | null,
                                     hierarchy: ConceptHierarchy | null, groupCuis: string[]): ConceptRow[] {
  if (!items || !hierarchy || !groupCuis || !groupCuis.length) return items || []
  const fpOnly = fpOnlyItems || []
  const allCuis = [...new Set([...items, ...fpOnly].map(row => row.cui))]
  const assignment = resolveGroups(allCuis, hierarchy, groupCuis)
  if (!assignment.size) return items

  const members = new Map<string, ConceptRow[]>()
  const ungrouped: ConceptRow[] = []
  items.forEach(row => {
    const group = assignment.get(row.cui)
    if (group === undefined) {
      ungrouped.push(row)
      return
    }
    members.set(group, [...(members.get(group) || []), row])
  })
  const fpOnlyMembers = new Map<string, ConceptRow[]>()
  fpOnly.forEach(row => {
    const group = assignment.get(row.cui)
    if (group === undefined || !members.has(group)) return
    fpOnlyMembers.set(group, [...(fpOnlyMembers.get(group) || []), row])
  })

  const groupRows = [...members.entries()].map(([group, rows]) =>
    buildGroupRow(group, hierarchy, rows, fpOnlyMembers.get(group) || []))
  return [...groupRows, ...ungrouped]
}

export interface TreeNode {
  cui: string
  name: string | null
  // Report concepts this concept would group; 0 when it can't be a group.
  members: number
  row: ConceptRow | null
}

export interface GroupTree {
  nodes: Map<string, TreeNode>
  children: Map<string, string[]>
  roots: string[]
}

export interface TreeRow {
  key: string
  cui: string
  depth: number
  hasChildren: boolean
  expanded: boolean
  match: boolean
}

// The part of the hierarchy useful for grouping: every possible group and every report concept,
// each placed under its nearest ancestors in that set. With focusCui, only that concept and the
// groups containing it. Unnamed concepts (outside the model's CDB) are skipped unless included,
// so named concepts link straight to their nearest named ancestor.
export function buildGroupTree (items: ConceptRow[], hierarchy: ConceptHierarchy,
                                { focusCui = null, includeUnnamed = false }: { focusCui?: string | null, includeUnnamed?: boolean } = {}
): GroupTree {
  const ancestorsOf = ancestorLookup(hierarchy)
  const rows = new Map(items.map(row => [row.cui, row]))
  const nodes = new Map<string, TreeNode>()
  groupCandidates(items, hierarchy).forEach(candidate => {
    if (!candidate.named && !includeUnnamed) return
    if (focusCui && !candidate.members.includes(focusCui)) return
    nodes.set(candidate.cui, {
      cui: candidate.cui,
      name: candidate.named ? candidate.name : null,
      members: candidate.members.length,
      row: rows.get(candidate.cui) || null
    })
  })
  const leaves = focusCui ? [focusCui] : [...rows.keys()]
  leaves.filter(cui => !nodes.has(cui)).forEach(cui => {
    const row = rows.get(cui) || null
    const rowName = row && row.concept_name && row.concept_name !== cui ? row.concept_name : null
    nodes.set(cui, { cui, name: rowName || conceptName(hierarchy, cui), members: 0, row })
  })

  const label = (cui: string) => (nodes.get(cui)?.name || cui).toLowerCase()
  const byLabel = (a: string, b: string) => label(a).localeCompare(label(b))
  const children = new Map<string, string[]>()
  const roots: string[] = []
  nodes.forEach((_, cui) => {
    const above = [...ancestorsOf(cui)].filter(ancestor => ancestor !== cui && nodes.has(ancestor))
    const nearest = above.filter(a => !above.some(b => b !== a && ancestorsOf(b).has(a)))
    if (!nearest.length) roots.push(cui)
    nearest.forEach(parent => children.set(parent, [...(children.get(parent) || []), cui]))
  })
  children.forEach(list => list.sort(byLabel))
  return { nodes, children, roots: roots.sort(byLabel) }
}

// Visible tree rows in display order. A concept with several parents appears under each one.
// A search shows matching concepts with their ancestors and descendants, fully expanded.
export function flattenGroupTree (tree: GroupTree,
                                  { query = '', isExpanded, limit = 500 }:
                                    { query?: string, isExpanded: (key: string, depth: number) => boolean, limit?: number }
): { rows: TreeRow[], truncated: boolean } {
  const q = query.trim().toLowerCase()
  const matches = new Set<string>()
  let visible: Set<string> | null = null
  if (q) {
    tree.nodes.forEach(node => {
      if ((node.name || '').toLowerCase().includes(q) || node.cui.toLowerCase().includes(q)) matches.add(node.cui)
    })
    const parents = new Map<string, string[]>()
    tree.children.forEach((kids, parent) => kids.forEach(kid => parents.set(kid, [...(parents.get(kid) || []), parent])))
    const shown = new Set<string>()
    const walkAll = (start: Iterable<string>, next: (cui: string) => string[] | undefined) => {
      const seen = new Set<string>()
      const stack = [...start]
      while (stack.length) {
        const cui = stack.pop() as string
        if (seen.has(cui)) continue
        seen.add(cui)
        shown.add(cui)
        stack.push(...(next(cui) || []))
      }
    }
    walkAll(matches, cui => parents.get(cui))
    walkAll(matches, cui => tree.children.get(cui))
    visible = shown
  }

  const rows: TreeRow[] = []
  let truncated = false
  const walk = (cui: string, depth: number, path: string[]) => {
    if (rows.length >= limit) {
      truncated = true
      return
    }
    const key = [...path, cui].join('/')
    const kids = (tree.children.get(cui) || [])
      .filter(kid => (!visible || visible.has(kid)) && kid !== cui && !path.includes(kid))
    const expanded = kids.length > 0 && (q ? true : isExpanded(key, depth))
    rows.push({ key, cui, depth, hasChildren: kids.length > 0, expanded, match: matches.has(cui) })
    if (expanded) kids.forEach(kid => walk(kid, depth + 1, [...path, cui]))
  }
  tree.roots.filter(root => !visible || visible.has(root)).forEach(root => walk(root, 0, []))
  return { rows, truncated }
}
