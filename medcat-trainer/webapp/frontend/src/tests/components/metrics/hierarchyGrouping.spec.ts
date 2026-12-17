import { describe, expect, it } from 'vitest'
import {
  buildGroupTree,
  flattenGroupTree,
  groupCandidates,
  groupConceptSummary,
  resolveGroups
} from '@/components/metrics/hierarchyGrouping'
import { example, fpOnlyItems, hierarchy, items } from './hierarchyFixtures'

const expandToDepth = (maxDepth: number) => (_key: string, depth: number) => depth < maxDepth

describe('hierarchyGrouping', () => {
  it('offers ancestors shared by more than one report concept, most specific first', () => {
    const candidates = groupCandidates(items(), hierarchy)
    expect(candidates.map(c => c.cui)).toEqual(['DM', 'ENDO', 'ROOT', 'FINDING'])
    expect(candidates[0].members.sort()).toEqual(['DM', 'DMT2'])
    expect(candidates[2].members).toHaveLength(3)
    expect(candidates.map(c => c.named)).toEqual([true, true, true, false])
  })

  it('treats a stored name equal to the CUI as unnamed, as older reports did', () => {
    const legacy = { ...hierarchy, FINDING: { name: 'FINDING', parents: [] } }
    expect(groupCandidates(items(), legacy).find(c => c.cui === 'FINDING')!.named).toBe(false)
  })

  it('builds a tree of groups and report concepts, skipping unnamed concepts by default', () => {
    const tree = buildGroupTree(items(), hierarchy)
    expect(tree.roots).toEqual(['ROOT'])
    expect(tree.children.get('ROOT')).toEqual(['ASTHMA', 'ENDO'])
    expect(tree.children.get('DM')).toEqual(['DMT2'])
    expect(tree.nodes.get('DM')!.members).toBe(2)
    expect(tree.nodes.get('DMT2')!.members).toBe(0)
    expect(tree.nodes.has('FINDING')).toBe(false)

    const withUnnamed = buildGroupTree(items(), hierarchy, { includeUnnamed: true })
    expect(withUnnamed.roots).toEqual(['FINDING'])
    expect(withUnnamed.nodes.get('FINDING')!.name).toBeNull()
  })

  it('shows the top levels by default and the full path to a focused concept', () => {
    const tree = buildGroupTree(items(), hierarchy)
    const { rows } = flattenGroupTree(tree, { isExpanded: expandToDepth(2) })
    expect(rows.map(r => [r.cui, r.depth, r.expanded])).toEqual([
      ['ROOT', 0, true], ['ASTHMA', 1, false], ['ENDO', 1, true], ['DM', 2, false]
    ])
    expect(rows[3].hasChildren).toBe(true)

    const focused = buildGroupTree(items(), hierarchy, { focusCui: 'DMT2' })
    expect(flattenGroupTree(focused, { isExpanded: () => true }).rows.map(r => r.cui))
      .toEqual(['ROOT', 'ENDO', 'DM', 'DMT2'])
  })

  it('searches by name or ID, keeping the path to each match', () => {
    const tree = buildGroupTree(items(), hierarchy)
    const byName = flattenGroupTree(tree, { query: 'type 2', isExpanded: () => false }).rows
    expect(byName.map(r => r.cui)).toEqual(['ROOT', 'ENDO', 'DM', 'DMT2'])
    expect(byName.filter(r => r.match).map(r => r.cui)).toEqual(['DMT2'])

    const byId = flattenGroupTree(tree, { query: 'endo', isExpanded: () => false }).rows
    expect(byId.map(r => r.cui)).toEqual(['ROOT', 'ENDO', 'DM', 'DMT2'])

    expect(flattenGroupTree(tree, { query: 'nothing like this', isExpanded: () => true }).rows).toEqual([])
  })

  it('lists a concept with several parents under each of them and caps long trees', () => {
    const dag = {
      LUNG: { name: 'Disorder of lung', parents: ['RESP', 'THORAX'] },
      RESP: { name: 'Respiratory disorder', parents: [] },
      THORAX: { name: 'Disorder of thorax', parents: [] },
      COPD: { name: 'COPD', parents: ['LUNG'] },
      ASTHMA: { name: 'Asthma', parents: ['LUNG'] }
    }
    const rows = [{ cui: 'COPD' }, { cui: 'ASTHMA' }]
    const tree = buildGroupTree(rows, dag)
    const flat = flattenGroupTree(tree, { isExpanded: () => true })
    expect(flat.rows.map(r => r.key)).toEqual([
      'THORAX', 'THORAX/LUNG', 'THORAX/LUNG/ASTHMA', 'THORAX/LUNG/COPD',
      'RESP', 'RESP/LUNG', 'RESP/LUNG/ASTHMA', 'RESP/LUNG/COPD'
    ])
    const capped = flattenGroupTree(tree, { isExpanded: () => true, limit: 3 })
    expect(capped.rows).toHaveLength(3)
    expect(capped.truncated).toBe(true)
  })

  it('returns the report unchanged when nothing is selected', () => {
    const source = items()
    expect(groupConceptSummary(source, fpOnlyItems(), hierarchy, [])).toBe(source)
  })

  it('counts annotations and predictions of different concepts in a group as matches', () => {
    const rows = groupConceptSummary(items(), fpOnlyItems(), hierarchy, ['DM'])
    expect(rows.map(r => r.cui)).toEqual(['DM', 'ASTHMA'])

    const group = rows[0]
    expect(group.is_group).toBe(true)
    expect(group.concept_name).toBe('Diabetes mellitus')
    expect(group.hierarchy_matches).toBe(2)
    expect([group.tps, group.fps, group.fns]).toEqual([5, 0, 0])
    expect(group.cui_f1).toBe(1)
    const tpExamples = group.tp_examples as Array<{ cui: string, gold_cui?: string, hierarchy_match?: boolean }>
    expect(tpExamples).toHaveLength(5)
    expect(tpExamples.filter(e => e.hierarchy_match).map(e => [e.cui, e.gold_cui]).sort())
      .toEqual([['DM', 'DMT2'], ['DMT1', 'DM']])
    expect(group.fn_examples).toEqual([])
    expect(group.fp_examples).toEqual([])
    expect(group.concept_count).toBe(5)
    expect((group.value as string[]).sort()).toEqual(['diabetes', 't2dm'])
    expect((group.grouped_concepts as Array<{ cui: string }>).map(c => c.cui)).toEqual(['DM', 'DMT2', 'DMT1'])

    expect(rows[1]).toEqual(items()[2])
  })

  it('does not match a gold annotation and prediction from different projects', () => {
    const source = items()
    source[0].fp_examples = [example('DM', 0, 2)]
    const [group] = groupConceptSummary(source, [], hierarchy, ['DM'])
    expect(group.hierarchy_matches).toBe(0)
    expect([group.tps, group.fps, group.fns]).toEqual([3, 1, 2])
  })

  it('assigns concepts to the most general selected group', () => {
    const assignment = resolveGroups(['DM', 'DMT2', 'ASTHMA'], hierarchy, ['DM', 'ROOT'])
    expect([...assignment.values()]).toEqual(['ROOT', 'ROOT', 'ROOT'])

    const rows = groupConceptSummary(items(), fpOnlyItems(), hierarchy, ['DM', 'ROOT'])
    expect(rows).toHaveLength(1)
    expect(rows[0].concept_name).toBe('Clinical finding')
    expect(groupConceptSummary(items(), [], hierarchy, ['FINDING'])[0].concept_name).toBe('FINDING')
    expect([rows[0].tps, rows[0].fps, rows[0].fns]).toEqual([8, 1, 0])
  })

  it('handles cycles in the hierarchy', () => {
    const cyclic = { A: { name: 'A', parents: ['B'] }, B: { name: 'B', parents: ['A'] } }
    const rows = [{ cui: 'A', tps: 1, fps: 0, fns: 0 }, { cui: 'B', tps: 1, fps: 0, fns: 0 }]
    expect(groupCandidates(rows, cyclic).map(c => c.cui).sort()).toEqual(['A', 'B'])
  })
})
