<template>
  <div class="hierarchy-tree">
    <div class="tree-controls">
      <input v-model="query"
             class="form-control tree-search"
             type="search"
             :placeholder="focusCui ? 'Filter parent concepts' : 'Search by concept name or ID'"
             aria-label="Search the concept hierarchy">
      <label v-if="unnamedCount" class="unnamed-toggle">
        <input v-model="includeUnnamed" type="checkbox">
        Show {{ unnamedCount }} parent {{ unnamedCount === 1 ? 'concept' : 'concepts' }} with no name in the model's CDB
      </label>
    </div>
    <div class="tree-rows">
      <div v-for="row in rows"
           :key="row.key"
           class="tree-row"
           :class="{ match: row.match, focus: row.cui === focusCui }"
           :style="{ paddingLeft: `${row.depth * 16 + 4}px` }">
        <button v-if="row.hasChildren"
                type="button"
                class="tree-toggle"
                :aria-label="`${row.expanded ? 'Collapse' : 'Expand'} ${row.label}`"
                @click="toggleExpanded(row)">
          <font-awesome-icon :icon="row.expanded ? 'chevron-down' : 'chevron-right'"></font-awesome-icon>
        </button>
        <span v-else class="tree-toggle"></span>
        <input v-if="row.members"
               type="checkbox"
               class="tree-check"
               :checked="modelValue.includes(row.cui)"
               :aria-label="`Group into ${row.label}`"
               @change="setGroup(row.cui, $event.target.checked)">
        <span v-else class="tree-check"></span>
        <span class="tree-name" :class="{ unnamed: !row.name }" :title="row.label">{{ row.label }}</span>
        <span class="tree-cui">{{ row.name ? row.cui : 'no name in model CDB' }}</span>
        <span v-if="row.members" class="tree-members">{{ row.members }} concepts</span>
        <span v-if="row.f1 !== null" class="tree-f1" :class="{ low: row.f1 < lowF1Threshold }">F1 {{ row.f1.toFixed(2) }}</span>
        <span v-if="row.absorbedBy" class="tree-absorbed">grouped into {{ row.absorbedBy }}</span>
      </div>
      <div v-if="!rows.length" class="tree-empty">No concepts match "{{ query }}"</div>
      <div v-if="truncated" class="tree-empty">Showing the first {{ rows.length }} rows. Refine the search to see more.</div>
    </div>
  </div>
</template>

<script>
import {
  ancestorLookup,
  buildGroupTree,
  conceptName,
  flattenGroupTree,
  groupCandidates
} from '@/components/metrics/hierarchyGrouping'

export default {
  name: 'HierarchyGroupTree',
  props: {
    items: {
      type: Array,
      required: true
    },
    hierarchy: {
      type: Object,
      required: true
    },
    // Selected group CUIs.
    modelValue: {
      type: Array,
      required: true
    },
    // Restrict the tree to this concept and the groups containing it.
    focusCui: {
      type: String,
      default: null
    },
    lowF1Threshold: {
      type: Number,
      default: 0.7
    }
  },
  emits: ['update:modelValue'],
  data() {
    return {
      query: '',
      includeUnnamed: false,
      // Rows whose expansion the user flipped from the default.
      toggled: {}
    }
  },
  computed: {
    unnamedCount() {
      return groupCandidates(this.items, this.hierarchy)
        .filter(candidate => !candidate.named && (!this.focusCui || candidate.members.includes(this.focusCui)))
        .length
    },
    tree() {
      return buildGroupTree(this.items, this.hierarchy, {
        focusCui: this.focusCui,
        includeUnnamed: this.includeUnnamed
      })
    },
    ancestorsOf() {
      return ancestorLookup(this.hierarchy)
    },
    flattened() {
      return flattenGroupTree(this.tree, { query: this.query, isExpanded: this.isExpanded })
    },
    truncated() {
      return this.flattened.truncated
    },
    rows() {
      return this.flattened.rows.map(row => {
        const node = this.tree.nodes.get(row.cui)
        const f1 = node.row ? Number(node.row.cui_f1) : NaN
        return {
          ...row,
          name: node.name,
          label: node.name || row.cui,
          members: node.members,
          f1: Number.isFinite(f1) ? f1 : null,
          absorbedBy: this.absorbedBy(row.cui)
        }
      })
    }
  },
  methods: {
    defaultExpanded(depth) {
      return this.focusCui ? true : depth < 2
    },
    isExpanded(key, depth) {
      return this.toggled[key] ? !this.defaultExpanded(depth) : this.defaultExpanded(depth)
    },
    toggleExpanded(row) {
      this.toggled = { ...this.toggled, [row.key]: !this.toggled[row.key] }
    },
    setGroup(cui, checked) {
      const others = this.modelValue.filter(selected => selected !== cui)
      this.$emit('update:modelValue', checked ? [...others, cui] : others)
    },
    absorbedBy(cui) {
      const ancestors = this.ancestorsOf(cui)
      const group = this.modelValue.find(selected => selected !== cui && ancestors.has(selected))
      return group ? (conceptName(this.hierarchy, group) || group) : null
    }
  }
}
</script>

<style scoped lang="scss">
.hierarchy-tree {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 420px;
}

.tree-controls {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.tree-search {
  flex: 1 1 260px;
  height: 32px;
  padding: 2px 8px;
}

.unnamed-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: $color-5;
  font-size: 0.85rem;
}

.tree-rows {
  max-height: 360px;
  overflow-y: auto;
  border: 1px solid $borders;
  border-radius: 4px;
  background: #fff;
}

.tree-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 26px;
  padding-right: 8px;
  font-size: 0.85rem;
  white-space: nowrap;

  &:hover {
    background: rgba($primary, 0.06);
  }

  &.match .tree-name {
    font-weight: 600;
  }

  &.focus .tree-name {
    font-style: italic;
  }
}

.tree-toggle {
  flex: 0 0 16px;
  width: 16px;
  padding: 0;
  border: 0;
  background: transparent;
  color: $text;
  font-size: 0.7rem;
}

.tree-check {
  flex: 0 0 14px;
  margin: 0;
}

.tree-name {
  overflow: hidden;
  text-overflow: ellipsis;

  &.unnamed {
    color: $color-5;
    font-variant-numeric: tabular-nums;
  }
}

.tree-cui,
.tree-absorbed {
  color: $color-5;
  font-size: 0.75rem;
}

.tree-members {
  padding: 0 6px;
  border: 1px solid $primary;
  border-radius: 10px;
  color: $primary;
  font-size: 0.75rem;
}

.tree-f1 {
  color: $success;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;

  &.low {
    color: $danger;
  }
}

.tree-empty {
  padding: 6px 8px;
  color: $color-5;
  font-size: 0.85rem;
}
</style>
