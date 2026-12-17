import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import HierarchyGroupTree from '@/components/metrics/HierarchyGroupTree.vue'
import { hierarchy, items } from './hierarchyFixtures'

const mountTree = (props = {}) => mount(HierarchyGroupTree, {
  props: { items: items(), hierarchy, modelValue: [], ...props },
  global: { stubs: { 'font-awesome-icon': true } }
})

const names = (wrapper: ReturnType<typeof mountTree>) => wrapper.findAll('.tree-name').map(name => name.text())

describe('metrics HierarchyGroupTree.vue', () => {
  it('shows the hierarchy with group sizes and report F1 scores', () => {
    const wrapper = mountTree()

    expect(names(wrapper)).toEqual(['Clinical finding', 'Asthma', 'Endocrine disorder', 'Diabetes mellitus'])
    const dmRow = wrapper.findAll('.tree-row')[3]
    expect(dmRow.text()).toContain('DM')
    expect(dmRow.text()).toContain('2 concepts')
    expect(dmRow.text()).toContain('F1 0.67')
    expect(dmRow.get('.tree-f1').classes()).toContain('low')
    expect(wrapper.findAll('.tree-row')[1].find('input[type="checkbox"]').exists()).toBe(false)
  })

  it('expands and collapses branches', async () => {
    const wrapper = mountTree()

    await wrapper.get('[aria-label="Expand Diabetes mellitus"]').trigger('click')
    expect(names(wrapper)).toContain('Diabetes mellitus type 2')

    await wrapper.get('[aria-label="Collapse Clinical finding"]').trigger('click')
    expect(names(wrapper)).toEqual(['Clinical finding'])
  })

  it('filters to matching concepts and the path to them', async () => {
    const wrapper = mountTree()

    await wrapper.get('.tree-search').setValue('type 2')
    expect(names(wrapper)).toEqual(['Clinical finding', 'Endocrine disorder', 'Diabetes mellitus', 'Diabetes mellitus type 2'])

    await wrapper.get('.tree-search').setValue('zzz')
    expect(wrapper.text()).toContain('No concepts match "zzz"')
  })

  it('reveals parents with no name in the model CDB on request', async () => {
    const wrapper = mountTree()
    expect(wrapper.text()).toContain('Show 1 parent concept with no name in the model\'s CDB')

    await wrapper.get('.unnamed-toggle input').setValue(true)

    expect(names(wrapper)[0]).toBe('FINDING')
    expect(wrapper.findAll('.tree-row')[0].text()).toContain('no name in model CDB')
  })

  it('emits the selected groups and marks concepts absorbed by a broader group', async () => {
    const wrapper = mountTree({ modelValue: ['ROOT'] })

    expect(wrapper.findAll('.tree-row')[2].text()).toContain('grouped into Clinical finding')

    await wrapper.get('[aria-label="Group into Diabetes mellitus"]').setValue(true)
    expect(wrapper.emitted('update:modelValue')![0]).toEqual([['ROOT', 'DM']])

    await wrapper.get('[aria-label="Group into Clinical finding"]').setValue(false)
    expect(wrapper.emitted('update:modelValue')![1]).toEqual([[]])
  })
})
