import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Alert,
} from 'react-native';
import EvilIcons from '@react-native-vector-icons/evil-icons';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../lib/supabase';

type InsightFocusItem = {
  id: string;
  title: string;
  due_date: string | null;
  start_time: string | null;
  priority: string | null;
};

type TaskInsights = {
  total: number;
  active: number;
  completed: number;
  overdue: number;
  upcoming: number;
  highPriority: number;
  focus: InsightFocusItem[];
  streak: number;
};

type TaskEvent = {
  id: string;
  event_type: string;
  created_at: string;
  payload: Record<string, unknown> | null;
  task?: { title?: string | null } | null;
};

export default function TaskInsightsScreen() {
  const navigation = useNavigation<any>();
  const [insights, setInsights] = React.useState<TaskInsights | null>(null);
  const [events, setEvents] = React.useState<TaskEvent[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const [{ data: insightData, error: insightError }, { data: eventsData, error: eventsError }] = await Promise.all([
        supabase.rpc('get_do_task_insights'),
        supabase
          .from('do_task_events')
          .select('id, event_type, created_at, payload, task:task_id(title)')
          .order('created_at', { ascending: false })
          .limit(25),
      ]);

      if (insightError) {
        console.warn('Failed to load insights', insightError);
        Alert.alert('Insights unavailable', insightError.message);
      } else if (insightData) {
        setInsights(parseInsights(insightData));
      }

      if (eventsError) {
        console.warn('Failed to load task events', eventsError);
      } else if (eventsData) {
        setEvents(eventsData as TaskEvent[]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  const onRefresh = React.useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const focus = insights?.focus ?? [];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1a1a1a" />
      <SafeAreaView edges={['top']} style={styles.headerArea}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn}>
            <EvilIcons name="chevron-left" size={30} color="#ffffff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Task Insights</Text>
          <View style={styles.iconBtn} />
        </View>
      </SafeAreaView>

      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.contentArea}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#ffffff" />}>
          {loading ? (
            <View style={styles.loadingState}>
              <ActivityIndicator color="#ffffff" />
            </View>
          ) : (
            <>
              {insights ? <InsightsSummary insights={insights} /> : null}
              {focus.length ? <FocusSection items={focus} /> : null}
              <EventsSection events={events} />
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

type InsightsSummaryProps = { insights: TaskInsights };

function InsightsSummary({ insights }: InsightsSummaryProps) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Overview</Text>
      <View style={styles.metricGrid}>
        {[
          { label: 'Active', value: insights.active },
          { label: 'Upcoming', value: insights.upcoming },
          { label: 'Overdue', value: insights.overdue },
          { label: 'Completed', value: insights.completed },
          { label: 'High Priority', value: insights.highPriority },
          { label: 'Streak', value: insights.streak },
        ].map((metric) => (
          <View key={metric.label} style={styles.metricCard}>
            <Text style={styles.metricValue}>{metric.value}</Text>
            <Text style={styles.metricLabel}>{metric.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

type FocusSectionProps = { items: InsightFocusItem[] };

function FocusSection({ items }: FocusSectionProps) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Focus Tasks</Text>
      {items.map((item) => (
        <View key={item.id} style={styles.focusCard}>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={2} style={styles.focusTitle}>{item.title}</Text>
            <Text style={styles.focusMeta}>{formatFocusMeta(item)}</Text>
          </View>
          <View style={styles.focusBadge}>
            <Text style={styles.focusBadgeText}>{(item.priority ?? 'N').toString().slice(0, 1).toUpperCase()}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

type EventsSectionProps = { events: TaskEvent[] };

function EventsSection({ events }: EventsSectionProps) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Recent Activity</Text>
      {events.length === 0 ? (
        <Text style={styles.emptyText}>No recent changes</Text>
      ) : (
        events.map((event) => (
          <View key={event.id} style={styles.eventRow}>
            <View style={styles.eventIcon}>
              <EvilIcons name={eventIcon(event.event_type)} size={24} color="#1a1a1a" />
            </View>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={2} style={styles.eventTitle}>{formatEventTitle(event)}</Text>
              <Text style={styles.eventMeta}>{formatEventMeta(event)}</Text>
            </View>
          </View>
        ))
      )}
    </View>
  );
}

function parseInsights(payload: any): TaskInsights {
  if (!payload || typeof payload !== 'object') {
    return {
      total: 0,
      active: 0,
      completed: 0,
      overdue: 0,
      upcoming: 0,
      highPriority: 0,
      focus: [],
      streak: 0,
    };
  }
  const focus: InsightFocusItem[] = Array.isArray(payload.focus)
    ? payload.focus.map((item: any, index: number) => ({
        id: item?.id ? String(item.id) : `focus-${index}`,
        title: item?.title ? String(item.title) : 'Untitled task',
        due_date: item?.due_date ?? null,
        start_time: item?.start_time ?? null,
        priority: item?.priority ?? null,
      }))
    : [];
  return {
    total: Number(payload.total) || 0,
    active: Number(payload.active) || 0,
    completed: Number(payload.completed) || 0,
    overdue: Number(payload.overdue) || 0,
    upcoming: Number(payload.upcoming) || 0,
    highPriority: Number(payload.highPriority) || 0,
    focus,
    streak: Number(payload.streak) || 0,
  };
}

function formatFocusMeta(item: InsightFocusItem): string {
  const segments: string[] = [];
  if (item.due_date) {
    const due = new Date(item.due_date);
    if (!Number.isNaN(due.getTime())) {
      segments.push(due.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
      segments.push(due.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));
    }
  }
  if (item.priority) {
    const label = String(item.priority);
    segments.push(label.charAt(0).toUpperCase() + label.slice(1));
  }
  if (segments.length === 0) return 'Tap to plan next steps';
  return segments.join(' • ');
}

function eventIcon(eventType: string): 'check' | 'clock' | 'refresh' | 'plus' | 'pencil' {
  switch (eventType) {
    case 'completed':
      return 'check';
    case 'snoozed':
      return 'clock';
    case 'resumed':
      return 'refresh';
    case 'created':
      return 'plus';
    default:
      return 'pencil';
  }
}

function formatEventTitle(event: TaskEvent): string {
  const title = event.task?.title ?? 'Task';
  switch (event.event_type) {
    case 'completed':
      return `Completed “${title}”`;
    case 'snoozed':
      return `Snoozed “${title}”`;
    case 'resumed':
      return `Resumed “${title}”`;
    case 'created':
      return `Created “${title}”`;
    default:
      return `Updated “${title}”`;
  }
}

function formatEventMeta(event: TaskEvent): string {
  const when = new Date(event.created_at);
  const timestamp = Number.isNaN(when.getTime())
    ? ''
    : when.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  if (event.event_type === 'snoozed' && event.payload?.until) {
    const until = new Date(String(event.payload.until));
    if (!Number.isNaN(until.getTime())) {
      return `${timestamp} • Until ${until.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
    }
  }
  return timestamp;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#121212' },
  headerArea: { backgroundColor: '#1a1a1a' },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  headerTitle: { color: '#ffffff', fontSize: 20, fontFamily: 'Quicksand-SemiBold' },
  iconBtn: { width: 44, padding: 6 },
  contentArea: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 32 },
  loadingState: { paddingVertical: 40, alignItems: 'center' },
  section: { marginTop: 20 },
  sectionTitle: { color: '#ffffff', fontSize: 16, fontFamily: 'Quicksand-SemiBold', marginBottom: 12 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metricCard: { flexBasis: '30%', minWidth: 140, backgroundColor: '#1f1f1f', borderRadius: 12, padding: 16 },
  metricValue: { color: '#ffffff', fontSize: 22, fontFamily: 'Quicksand-Bold' },
  metricLabel: { color: '#9b9b9b', fontSize: 12, fontFamily: 'Quicksand-SemiBold', marginTop: 4 },
  focusCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1f1f1f', borderRadius: 12, padding: 16, marginBottom: 10 },
  focusTitle: { color: '#ffffff', fontSize: 15, fontFamily: 'Quicksand-SemiBold' },
  focusMeta: { color: '#9b9b9b', fontSize: 12, fontFamily: 'Quicksand-SemiBold', marginTop: 6 },
  focusBadge: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#2d9cdb', alignItems: 'center', justifyContent: 'center', marginLeft: 12 },
  focusBadgeText: { color: '#ffffff', fontSize: 16, fontFamily: 'Quicksand-Bold' },
  emptyText: { color: '#9b9b9b', fontFamily: 'Quicksand-SemiBold' },
  eventRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1f1f1f', borderRadius: 12, padding: 12, marginBottom: 10 },
  eventIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  eventTitle: { color: '#ffffff', fontSize: 14, fontFamily: 'Quicksand-SemiBold' },
  eventMeta: { color: '#9b9b9b', fontSize: 12, fontFamily: 'Quicksand-SemiBold', marginTop: 4 },
});
