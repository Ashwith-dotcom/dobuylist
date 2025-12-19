import EvilIcons from '@react-native-vector-icons/evil-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ActivityIndicator,
  Alert,
  useWindowDimensions,
  TextInput,
  ScrollView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../lib/supabase';
import {
  cancelTaskNotifications,
  syncTaskNotifications,
  TaskNotificationRecord,
} from '../services/notifications';

export type DoListScreenProps = { onBack?: () => void };

type TaskRow = TaskNotificationRecord & {
  description: string | null;
  color: string | null;
  notify_at: string | null;
  created_at: string;
  completed_at: string | null;
  priority: string | null;
  repeat_interval: number | null;
  repeat_unit: string | null;
  repeat_weekdays: number[] | null;
  is_virtual?: boolean | null;
};

type StatusFilter = 'all' | 'active' | 'completed' | 'overdue' | 'upcoming';
type SortOption = 'due' | 'priority' | 'created';

const STATUS_OPTIONS: Array<{ label: string; value: StatusFilter }> = [
  { label: 'All', value: 'all' },
  { label: 'Active', value: 'active' },
  { label: 'Upcoming', value: 'upcoming' },
  { label: 'Overdue', value: 'overdue' },
  { label: 'Completed', value: 'completed' },
];

const SORT_OPTIONS: Array<{ label: string; value: SortOption }> = [
  { label: 'Due', value: 'due' },
  { label: 'Priority', value: 'priority' },
  { label: 'Recent', value: 'created' },
];

const PRIORITY_RANK: Record<string, number> = { high: 0, normal: 1, low: 2 };

const PRIORITY_THEME: Record<'low' | 'normal' | 'high', { bg: string; border: string; text: string }> = {
  high: { bg: '#e67e2215', border: '#e67e22', text: '#e67e22' },
  normal: { bg: '#2d9cdb15', border: '#2d9cdb', text: '#2d9cdb' },
  low: { bg: '#95a5a615', border: '#95a5a6', text: '#95a5a6' },
};

const STATUS_THEME: Record<Exclude<StatusFilter, 'all'>, { bg: string; text: string }> = {
  active: { bg: '#27ae6015', text: '#27ae60' },
  upcoming: { bg: '#2980b915', text: '#2980b9' },
  overdue: { bg: '#c0392b15', text: '#c0392b' },
  completed: { bg: '#7f8c8d20', text: '#7f8c8d' },
};

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function DoListScreen({ onBack }: DoListScreenProps) {
  const navigation = useNavigation<any>();
  const { width, height } = useWindowDimensions();

  const [records, setRecords] = useState<TaskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [sortBy, setSortBy] = useState<SortOption>('due');
 const [actionTaskId, setActionTaskId] = useState<string | null>(null);
 const [now, setNow] = useState(() => new Date());
 const [postponeTarget, setPostponeTarget] = useState<TaskRow | null>(null);
 const [postponeBase, setPostponeBase] = useState<Date | null>(null);
 const [showPostponeDatePicker, setShowPostponeDatePicker] = useState(false);
 const [showPostponeTimePicker, setShowPostponeTimePicker] = useState(false);
 const [extendTarget, setExtendTarget] = useState<TaskRow | null>(null);
 const [extendPickerValue, setExtendPickerValue] = useState<Date>(() => {
   const base = new Date(0);
   base.setHours(0, 30, 0, 0);
   return base;
 });
 const [showExtendPicker, setShowExtendPicker] = useState(false);
 const [postponingId, setPostponingId] = useState<string | null>(null);
 const [extendingId, setExtendingId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const contentWidth = Math.min(width * 0.94, 680);
  const horizontalInset = Math.max((width - contentWidth) / 2, 12);
  const fabRight = Math.max(horizontalInset, 20);
  const fabBottom = Math.max(height * 0.04, 24);

  const dynamicStyles = useMemo(
    () => ({
      contentCard: { width: contentWidth, alignSelf: 'center', minHeight: height * 0.6 },
      taskRowWrapper: { marginHorizontal: horizontalInset },
      fab: { right: fabRight, bottom: fabBottom },
    }),
    [contentWidth, fabBottom, fabRight, height, horizontalInset],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const today = new Date();
      const from = new Date(today);
      const to = new Date(today);
      from.setDate(from.getDate() - 365);
      to.setDate(to.getDate() + 365);
      const p_from = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}`;
      const p_to = `${to.getFullYear()}-${String(to.getMonth() + 1).padStart(2, '0')}-${String(to.getDate()).padStart(2, '0')}`;
      const { data, error } = await supabase.rpc('get_do_tasks_window', { p_from, p_to });
      if (error) {
        Alert.alert('Error', error.message);
        setRecords([]);
        return;
      }
      const rows = (data ?? []) as TaskRow[];
      setRecords(rows);
      try {
        const real = rows.filter((r) => !r.is_virtual);
        await syncTaskNotifications(real);
      } catch (notifyError) {
        console.warn('Failed to sync task notifications', notifyError);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = navigation.addListener('focus', () => load());
    load();
    return unsub;
  }, [navigation, load]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: records.length,
      active: 0,
      completed: 0,
      overdue: 0,
      upcoming: 0,
    };
    records.forEach((row) => {
      const status = getTaskStatus(row, now);
      if (status !== 'all') counts[status] = (counts[status] || 0) + 1;
    });
    return counts;
  }, [records, now]);

  const filteredRecords = useMemo(() => {
    const today = now;
    const term = search.trim().toLowerCase();
    const base = records.filter((row) => {
      if (term) {
        const haystack = `${row.title ?? ''} ${row.description ?? ''}`.toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      const status = getTaskStatus(row, today);
      if (statusFilter === 'all') return true;
      return status === statusFilter;
    });

    const sorted = [...base].sort((a, b) => {
      if (sortBy === 'priority') {
        const left = PRIORITY_RANK[(a.priority ?? 'normal').toLowerCase()] ?? 1;
        const right = PRIORITY_RANK[(b.priority ?? 'normal').toLowerCase()] ?? 1;
        if (left !== right) return left - right;
        return compareDate(parseDate(a.due_date), parseDate(b.due_date));
      }
      if (sortBy === 'created') {
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
      return compareDate(parseDate(a.due_date), parseDate(b.due_date));
    });

    return sorted;
  }, [records, search, statusFilter, sortBy, now]);

 const resetPostponeState = useCallback(() => {
   setPostponeTarget(null);
   setPostponeBase(null);
   setShowPostponeDatePicker(false);
   setShowPostponeTimePicker(false);
   setPostponingId(null);
 }, []);

 const openPostpone = useCallback((task: TaskRow) => {
   const baseDate = parseDate(task.due_date) ?? new Date();
   if (task.start_time) {
     const [hour, minute] = task.start_time.split(':');
     baseDate.setHours(Number(hour) || 0, Number(minute) || 0, 0, 0);
   } else {
     const nowRef = new Date();
     baseDate.setHours(nowRef.getHours(), nowRef.getMinutes(), 0, 0);
   }
   setExtendTarget(null);
   setShowExtendPicker(false);
   setPostponeTarget(task);
   setPostponeBase(baseDate);
   setShowPostponeTimePicker(false);
   setShowPostponeDatePicker(true);
 }, []);

 const applyPostpone = useCallback(async (finalDate: Date) => {
   if (!postponeTarget) return;
   setPostponingId(postponeTarget.id);
   try {
     const y = finalDate.getFullYear();
     const m = String(finalDate.getMonth() + 1).padStart(2, '0');
     const d = String(finalDate.getDate()).padStart(2, '0');
     const hh = String(finalDate.getHours()).padStart(2, '0');
     const mm = String(finalDate.getMinutes()).padStart(2, '0');
     const { error } = await supabase.rpc('postpone_do_task', {
       p_task_id: postponeTarget.id,
       p_new_date: `${y}-${m}-${d}`,
       p_new_time: `${hh}:${mm}:00`,
     });
     if (error) throw error;
     await load();
   } catch (error: any) {
     Alert.alert('Error', error?.message ?? 'Failed to postpone task');
   } finally {
     setPostponingId(null);
     resetPostponeState();
   }
 }, [postponeTarget, load, resetPostponeState]);

 const resetExtendState = useCallback(() => {
   setExtendTarget(null);
   setShowExtendPicker(false);
 }, []);

 const openExtend = useCallback((task: TaskRow) => {
   setPostponeTarget(null);
   setShowPostponeDatePicker(false);
   setShowPostponeTimePicker(false);
   setExtendTarget(task);
   const preset = new Date(0);
   preset.setHours(0, 30, 0, 0);
   setExtendPickerValue(preset);
   setShowExtendPicker(true);
 }, []);

 const applyExtend = useCallback(async (minutes: number) => {
   if (!extendTarget || minutes <= 0) return;
   setExtendingId(extendTarget.id);
   try {
     const { error } = await supabase.rpc('extend_do_task_estimate', {
       p_task_id: extendTarget.id,
       p_extra_minutes: minutes,
     });
     if (error) throw error;
     await load();
   } catch (error: any) {
     Alert.alert('Error', error?.message ?? 'Failed to extend estimate');
   } finally {
     setExtendingId(null);
     resetExtendState();
   }
 }, [extendTarget, load, resetExtendState]);

 const handlePostponeDateChange = useCallback(
   (event: any, selected?: Date) => {
     setShowPostponeDatePicker(false);
     if (event?.type === 'dismissed' || !selected) {
       resetPostponeState();
       return;
     }
     const next = new Date(selected);
     const reference = postponeBase ?? new Date();
     next.setHours(reference.getHours(), reference.getMinutes(), 0, 0);
     setPostponeBase(next);
     setShowPostponeTimePicker(true);
   },
   [postponeBase, resetPostponeState],
 );

 const handlePostponeTimeChange = useCallback(
   (event: any, selected?: Date) => {
     setShowPostponeTimePicker(false);
     if (event?.type === 'dismissed' || !selected || !postponeBase) {
       resetPostponeState();
       return;
     }
     const next = new Date(postponeBase);
     next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
     applyPostpone(next);
   },
   [postponeBase, applyPostpone, resetPostponeState],
 );

 const handleExtendChange = useCallback(
   (event: any, selected?: Date) => {
     if (Platform.OS !== 'ios') {
       setShowExtendPicker(false);
     }
     if (event?.type === 'dismissed') {
       resetExtendState();
       return;
     }
     if (selected) {
       setExtendPickerValue(selected);
       const minutes = selected.getHours() * 60 + selected.getMinutes();
       if (minutes > 0) {
         applyExtend(minutes);
       }
     }
   },
   [applyExtend, resetExtendState],
 );

 const handleComplete = useCallback(
   async (id: string) => {
     setActionTaskId(id);
     try {
       const { error } = await supabase.rpc('complete_do_task', { p_task_id: id });
       if (error) throw error;
       await load();
     } catch (error: any) {
       Alert.alert('Error', error?.message ?? 'Failed to complete task');
     } finally {
       setActionTaskId(null);
     }
   },
   [load],
 );

 const confirmDelete = (id: string) => {
   Alert.alert('Delete task', 'Are you sure you want to delete this task?', [
     { text: 'Cancel', style: 'cancel' },
     { text: 'Delete', style: 'destructive', onPress: () => deleteTask(id) },
   ]);
 };

 const deleteTask = async (id: string) => {
    setActionTaskId(id);
    const { error } = await supabase.rpc('delete_do_task', { p_task_id: id });
    if (error) Alert.alert('Error', error.message);
    else {
      await cancelTaskNotifications(id);
      await load();
    }
    setActionTaskId(null);
  };

  const renderTask = (row: TaskRow) => {
    const expanded = expandedId === row.id;
    const due = parseDate(row.due_date);
    const status = getTaskStatus(row, now);
    const statusTheme = STATUS_THEME[status === 'all' ? 'active' : status];
    const priorityKey = ((row.priority ?? 'normal') as 'low' | 'normal' | 'high');
    const priorityTheme = PRIORITY_THEME[priorityKey] ?? PRIORITY_THEME.normal;
    const repeatLabel = describeRepeat(row);
    const estimateLabel = formatEstimate(row.estimate_minutes);
    const dueLabel = due ? `${monthNames[due.getMonth()]} ${String(due.getDate())}` : '-';
    const startLabel = formatStartTime(row);
    const endLabel = formatEndTime(row);
    const completedLabel = row.completed_at ? formatDateTime(row.completed_at) : null;

    const isVirtual = Boolean((row as any).is_virtual);
    return (
      <View key={row.id} style={[dlStyles.taskRowWrapper, dynamicStyles.taskRowWrapper]}>
        <View style={[dlStyles.taskAccent, { backgroundColor: row.color || '#2d9cdb' }]} />
        <View style={dlStyles.taskCard}>
          <View style={dlStyles.taskHeader}>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={2} style={dlStyles.taskTitle}>{row.title}</Text>
              {row.description ? (
                <Text numberOfLines={2} style={dlStyles.taskSubtitle}>{row.description}</Text>
              ) : null}
              <View style={dlStyles.badgeRow}>
                <View style={[dlStyles.statusBadge, { backgroundColor: statusTheme.bg }]}>
                  <Text style={[dlStyles.statusBadgeText, { color: statusTheme.text }]}>{statusLabel(status)}</Text>
                </View>
                <View style={[dlStyles.priorityPill, { borderColor: priorityTheme.border, backgroundColor: priorityTheme.bg }]}>
                  <Text style={[dlStyles.priorityText, { color: priorityTheme.text }]}>{priorityKey.charAt(0).toUpperCase() + priorityKey.slice(1)}</Text>
                </View>
                {repeatLabel ? <Text style={dlStyles.repeatText}>{repeatLabel}</Text> : null}
                {isVirtual ? (
                  <View style={[dlStyles.statusBadge, { backgroundColor: '#7f8c8d20', marginLeft: 6 }]}>
                    <Text style={[dlStyles.statusBadgeText, { color: '#7f8c8d' }]}>Virtual</Text>
                  </View>
                ) : null}
              </View>
            </View>
            <TouchableOpacity onPress={() => setExpandedId(expanded ? null : row.id)} style={dlStyles.chevronBtn}>
              <EvilIcons name={expanded ? 'chevron-up' : 'chevron-down'} size={26} color="#7f8c8d" />
            </TouchableOpacity>
          </View>

          <View style={dlStyles.metaRow}>
            <View style={dlStyles.metaItem}>
              <Text style={dlStyles.metaLabel}>Due</Text>
              <Text style={dlStyles.metaValue}>{dueLabel}</Text>
            </View>
            <View style={dlStyles.metaItem}>
              <Text style={dlStyles.metaLabel}>Start</Text>
              <Text style={dlStyles.metaValue}>{startLabel}</Text>
            </View>
            <View style={dlStyles.metaItem}>
              <Text style={dlStyles.metaLabel}>Estimate</Text>
              <Text style={dlStyles.metaValue}>{estimateLabel}</Text>
            </View>
          <View style={dlStyles.metaItem}>
            <Text style={dlStyles.metaLabel}>End</Text>
            <Text style={dlStyles.metaValue}>{endLabel}</Text>
          </View>
          </View>

          {completedLabel ? (
            <View style={dlStyles.metaRow}>
              <View style={dlStyles.metaItem}>
                <Text style={dlStyles.metaLabel}>Completed</Text>
                <Text style={dlStyles.metaValue}>{completedLabel}</Text>
              </View>
            </View>
          ) : null}

          {expanded ? (
            <View style={dlStyles.expandArea}>
              <View style={dlStyles.expandRow}>
                <Text style={dlStyles.expandLabel}>Notifications</Text>
                <Text style={dlStyles.expandValue}>{row.notify_enabled ? 'On' : 'Off'}</Text>
              </View>
              {repeatLabel ? (
                <View style={dlStyles.expandRow}>
                  <Text style={dlStyles.expandLabel}>Repeats</Text>
                  <Text style={dlStyles.expandValue}>{repeatLabel}</Text>
                </View>
              ) : null}
              <View style={dlStyles.expandRow}>
                <Text style={dlStyles.expandLabel}>Created</Text>
                <Text style={dlStyles.expandValue}>{formatDateTime(row.created_at)}</Text>
              </View>

              <View style={dlStyles.actionRowWrap}>
                {!row.completed_at ? (
                  <View style={dlStyles.actionRow}>
                    <TouchableOpacity
                      style={dlStyles.smallBtn}
                      disabled={actionTaskId === row.id || isVirtual}
                      onPress={() => handleComplete(row.id)}
                    >
                      <EvilIcons name="check" size={22} color="#1a1a1a" />
                      <Text style={dlStyles.smallBtnText}>{actionTaskId === row.id ? 'Working...' : 'Complete'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[dlStyles.smallBtn, { marginLeft: 8 }]}
                      disabled={postponingId === row.id || isVirtual}
                      onPress={() => openPostpone(row)}
                    >
                      <EvilIcons name="calendar" size={22} color="#1a1a1a" />
                      <Text style={dlStyles.smallBtnText}>{postponingId === row.id ? 'Postponing...' : 'Postpone'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[dlStyles.smallBtn, { marginLeft: 8 }]}
                      disabled={extendingId === row.id || isVirtual}
                      onPress={() => openExtend(row)}
                    >
                      <EvilIcons name="clock" size={22} color="#1a1a1a" />
                      <Text style={dlStyles.smallBtnText}>{extendingId === row.id ? 'Extending...' : 'Extend'}</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
                <View style={[dlStyles.actionRow, { marginTop: row.completed_at ? 0 : 12 }]}>
                  <TouchableOpacity style={dlStyles.smallBtn} onPress={() => navigation.navigate('AddTask', { task: row })} disabled={isVirtual}>
                    <EvilIcons name="pencil" size={22} color="#1a1a1a" />
                    <Text style={dlStyles.smallBtnText}>Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[dlStyles.smallBtn, { marginLeft: 10 }]} onPress={() => confirmDelete(row.id)} disabled={isVirtual}>
                    <EvilIcons name="trash" size={22} color="#1a1a1a" />
                    <Text style={dlStyles.smallBtnText}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <View style={dlStyles.screen}>
      <StatusBar barStyle="light-content" backgroundColor="#1a1a1a" translucent={false} />
      <SafeAreaView edges={['top']} style={{ backgroundColor: '#1a1a1a' }}>
        <View style={dlStyles.header}>
          <View style={dlStyles.headerRow}>
            <TouchableOpacity onPress={() => (onBack ? onBack() : navigation.goBack())} style={dlStyles.iconButton}>
              <EvilIcons name="chevron-left" size={30} color="#ffffff" />
            </TouchableOpacity>
            <Text style={dlStyles.headerTitle}>Do List</Text>
            <View style={[dlStyles.iconButton, { alignItems: 'flex-end' }]} />
          </View>
          <View style={dlStyles.searchBox}>
            <EvilIcons name="search" size={20} color="#bdbdbd" />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search tasks"
              placeholderTextColor="#bdbdbd"
              style={dlStyles.searchInput}
              returnKeyType="search"
            />
            {search ? (
              <TouchableOpacity onPress={() => setSearch('')} style={dlStyles.clearBtn}>
                <EvilIcons name="close" size={20} color="#bdbdbd" />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </SafeAreaView>

      <View style={[dlStyles.contentCard, dynamicStyles.contentCard]}>
        <View style={dlStyles.tasksHeaderRow}>
          <Text style={dlStyles.tasksHeader}>Tasks</Text>
          <TouchableOpacity onPress={() => navigation.navigate('TaskInsights')} style={dlStyles.linkBtn}>
            <Text style={dlStyles.linkText}>Insights</Text>
            <EvilIcons name="arrow-right" size={22} color="#7f8c8d" />
          </TouchableOpacity>
        </View>

        <View style={dlStyles.filterWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingRight: 16 }}>
            {STATUS_OPTIONS.map((option) => {
              const isActive = statusFilter === option.value;
              const count = option.value === 'all' ? records.length : statusCounts[option.value] ?? 0;
              return (
                <TouchableOpacity
                  key={option.value}
                  style={[dlStyles.filterChip, isActive && dlStyles.filterChipActive]}
                  onPress={() => setStatusFilter(option.value)}
                  activeOpacity={0.85}
                >
                  <Text style={[dlStyles.filterChipText, isActive && dlStyles.filterChipTextActive]}>
                    {option.label}
                    {option.value === 'all' || count === 0 ? '' : ` (${count})`}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        <View style={dlStyles.sortRow}>
          <Text style={dlStyles.sortLabel}>Sort</Text>
          <View style={dlStyles.sortOptions}>
            {SORT_OPTIONS.map((option) => {
              const isActive = sortBy === option.value;
              return (
                <TouchableOpacity
                  key={option.value}
                  style={[dlStyles.sortChip, isActive && dlStyles.sortChipActive]}
                  onPress={() => setSortBy(option.value)}
                  activeOpacity={0.85}
                >
                  <Text style={[dlStyles.sortChipText, isActive && dlStyles.sortChipTextActive]}>{option.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

       {loading ? (
  <View style={{ paddingVertical: 40, alignItems: 'center' }}>
    <ActivityIndicator color="#1a1a1a" />
  </View>
) : filteredRecords.length === 0 ? (
  <Text style={dlStyles.emptyState}>
    {records.length === 0 ? 'No tasks yet' : 'No tasks match the current filters'}
  </Text>
) : (
  <>
    {showPostponeDatePicker && postponeBase && (
      <DateTimePicker
        value={postponeBase}
        mode="date"
        display={Platform.OS === 'ios' ? 'spinner' : 'calendar'}
        onChange={handlePostponeDateChange}
      />
    )}

    {showPostponeTimePicker && postponeBase && (
      <DateTimePicker
        value={postponeBase}
        mode="time"
        is24Hour
        display={Platform.OS === 'ios' ? 'spinner' : 'spinner'}
        onChange={handlePostponeTimeChange}
      />
    )}

    {showExtendPicker && (
      <DateTimePicker
        value={extendPickerValue}
        mode="time"
        is24Hour
        display={Platform.OS === 'ios' ? 'spinner' : 'spinner'}
        onChange={handleExtendChange}
      />
    )}

    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: 100 }}
    >
      {filteredRecords.map(renderTask)}
    </ScrollView>
  </>
)}

      </View>

      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Add task"
        style={[dlStyles.fab, dynamicStyles.fab]}
        activeOpacity={0.8}
        onPress={() => navigation.navigate('AddTask')}
      >
        <EvilIcons name="plus" size={28} color="#ffffff" />
      </TouchableOpacity>
    </View>
  );
}

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function compareDate(a: Date | null, b: Date | null): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.getTime() - b.getTime();
}

function getTaskStatus(row: TaskRow, now: Date): StatusFilter {
  if (row.completed_at) return 'completed';
  const due = parseDate(row.due_date);
  if (!due) return 'active';
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (due.getTime() < today.getTime()) return 'overdue';
  if (due.getTime() === today.getTime()) return 'active';
  return 'upcoming';
}

function formatEstimate(minutes: number | null | undefined): string {
  const value = Number(minutes) || 0;
  if (value <= 0) return '-';
  if (value % 60 === 0) {
    const hours = value / 60;
    return `${hours} hr${hours === 1 ? '' : 's'}`;
  }
  if (value > 60) {
    const hours = Math.floor(value / 60);
    const rem = value % 60;
    const hourLabel = hours > 0 ? `${hours} hr${hours === 1 ? '' : 's'} ` : '';
    return `${hourLabel}${rem} min`;
  }
  return `${value} min`;
}

function describeRepeat(row: TaskRow): string | null {
  const interval = Number(row.repeat_interval) || 0;
  const unit = (row.repeat_unit ?? 'none').toLowerCase();
  if (interval <= 0 || unit === 'none') return null;
  if (unit === 'day') return interval === 1 ? 'Daily' : `Daily for ${interval} days`;
  if (unit === 'week') {
    const days = row.repeat_weekdays && row.repeat_weekdays.length
      ? row.repeat_weekdays
          .filter((d) => typeof d === 'number' && d >= 0 && d <= 6)
          .map((d) => WEEKDAY_LABELS[d])
          .join(', ')
      : null;
    const prefix = interval === 1 ? 'Weekly' : `Weekly for ${interval} weeks`;
    return days ? `${prefix} on ${days}` : prefix;
  }
  if (unit === 'month') return interval === 1 ? 'Monthly' : `Monthly for ${interval} months`;
  return null;
}

function formatStartTime(row: TaskRow): string {
  if (!row.start_time) return '-';
  const parts = row.start_time.split(':');
  if (parts.length >= 2) return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}`;
  return row.start_time;
}

function formatEndTime(row: TaskRow): string {
  const estimate = Number(row.estimate_minutes) || 0;
  if (!row.start_time || estimate <= 0) return '-';
  const parts = row.start_time.split(':');
  const hour = Number(parts[0]) || 0;
  const minute = Number(parts[1]) || 0;
  const endMinutes = hour * 60 + minute + estimate;
  const endHour = Math.floor((endMinutes % (24 * 60)) / 60);
  const endMinute = endMinutes % 60;
  return `${String(endHour).padStart(2, '0')}:${String(endMinute).padStart(2, '0')}`;
}

function formatDateTime(value: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

function statusLabel(value: StatusFilter): string {
  switch (value) {
    case 'active':
      return 'In progress';
    case 'completed':
      return 'Completed';
    case 'overdue':
      return 'Overdue';
    case 'upcoming':
      return 'Upcoming';
    default:
      return 'All';
  }
}


const dlStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#d9d6cf' },
  header: { backgroundColor: '#1a1a1a', paddingHorizontal: 16, paddingBottom: 12, paddingTop: 8 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  headerTitle: { color: '#ffffff', fontSize: 18, fontFamily: 'Quicksand-SemiBold' },
  iconButton: { padding: 6, width: 44 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2a2a2a',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    color: '#efefef',
    fontFamily: 'Quicksand-SemiBold',
    fontSize: 14,
  },
  clearBtn: { padding: 4 },
  contentCard: {
    flex: 1,
    backgroundColor: '#efefed',
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    paddingTop: 12,
  },
  tasksHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 8 },
  tasksHeader: { color: '#333333', fontSize: 18, fontFamily: 'Quicksand-SemiBold' },
  linkBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: '#ffffff20' },
  linkText: { color: '#7f8c8d', fontSize: 13, fontFamily: 'Quicksand-SemiBold', marginRight: 4 },
  filterWrap: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#bdbdbd',
    backgroundColor: 'transparent',
    marginRight: 10,
  },
  filterChipActive: { backgroundColor: '#1a1a1a', borderColor: '#1a1a1a' },
  filterChipText: { color: '#7f8c8d', fontSize: 13, fontFamily: 'Quicksand-SemiBold' },
  filterChipTextActive: { color: '#ffffff' },
  sortRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 4 },
  sortLabel: { color: '#7f8c8d', fontFamily: 'Quicksand-SemiBold', fontSize: 13 },
  sortOptions: { flexDirection: 'row', alignItems: 'center' },
  sortChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#bdbdbd',
    marginLeft: 8,
  },
  sortChipActive: { backgroundColor: '#1a1a1a', borderColor: '#1a1a1a' },
  sortChipText: { color: '#7f8c8d', fontFamily: 'Quicksand-SemiBold', fontSize: 12 },
  sortChipTextActive: { color: '#ffffff' },
  taskRowWrapper: { marginTop: 10, marginBottom: 12 },
  taskAccent: { position: 'absolute', left: 0, top: 10, bottom: 10, width: 4, borderRadius: 2 },
  taskCard: { backgroundColor: '#ffffff', borderRadius: 12, padding: 14, elevation: 1, shadowColor: '#00000020' },
  taskHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  taskTitle: { color: '#1a1a1a', fontSize: 16, fontFamily: 'Quicksand-SemiBold', marginBottom: 4 },
  taskSubtitle: { color: '#7f8c8d', fontSize: 13, fontFamily: 'Quicksand-SemiBold', marginBottom: 6 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  statusBadge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  statusBadgeText: { fontSize: 11, fontFamily: 'Quicksand-SemiBold' },
  priorityPill: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 4 },
  priorityText: { fontSize: 11, fontFamily: 'Quicksand-SemiBold' },
  repeatText: { color: '#7f8c8d', fontSize: 11, fontFamily: 'Quicksand-SemiBold' },
  chevronBtn: { padding: 4, marginLeft: 6 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 10 },
  metaItem: { flex: 1 },
  metaLabel: { color: '#7f8c8d', fontSize: 11, fontFamily: 'Quicksand-SemiBold' },
  metaValue: { color: '#1a1a1a', fontSize: 14, fontFamily: 'Quicksand-SemiBold', marginTop: 4 },
  expandArea: { borderTopWidth: 1, borderTopColor: '#eee', paddingTop: 12, marginTop: 12 },
  expandRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
  expandLabel: { color: '#666', fontSize: 12, fontFamily: 'Quicksand-SemiBold' },
  expandValue: { color: '#1a1a1a', fontSize: 13, fontFamily: 'Quicksand-SemiBold', textAlign: 'right' },
  actionRowWrap: { marginTop: 8 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#efefef',
    borderWidth: 1,
    borderColor: '#dcdcdc',
  },
  smallBtnText: { color: '#1a1a1a', fontSize: 12, fontFamily: 'Quicksand-SemiBold', marginLeft: 6 },
  emptyState: { textAlign: 'center', color: '#7f8c8d', fontFamily: 'Quicksand-SemiBold', marginTop: 30 },
  fab: { position: 'absolute', width: 56, height: 56, borderRadius: 28, backgroundColor: '#1a1a1a', alignItems: 'center', justifyContent: 'center', elevation: 4 },
});
