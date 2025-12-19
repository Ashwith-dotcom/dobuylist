import EvilIcons from '@react-native-vector-icons/evil-icons';
import MaterialIcons from "@react-native-vector-icons/material-icons";
import React from 'react';
import { Alert, StatusBar, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../lib/supabase';
import { syncTaskNotifications, TaskNotificationRecord } from '../services/notifications';

type Props = {
  onPressDoList: () => void;
  onPressBuyList: () => void;
  onPressSplit: () => void;
  onPressInsights: () => void;
};

type RawTask = TaskNotificationRecord & {
  notify_at: string | null;
  description?: string | null;
  completed_at?: string | null;
  priority?: string | null;
  repeat_interval?: number | null;
  repeat_unit?: string | null;
};

type DerivedTask = {
  id: string;
  title: string;
  start: Date;
  end: Date;
  hasExplicitStart: boolean;
};

type StatusDetails =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'upcoming'; title: string; startTimeLabel: string; dateLabel: string }
  | { kind: 'active'; title: string; endTimeLabel: string; countdown: string };

type TaskInsights = {
  total: number;
  active: number;
  completed: number;
  overdue: number;
  upcoming: number;
  highPriority: number;
  streak: number;
};


export default function HomeScreen({ onPressDoList, onPressBuyList, onPressSplit, onPressInsights }: Props) {
  const [tasks, setTasks] = React.useState<RawTask[]>([]);
  const [loadingTasks, setLoadingTasks] = React.useState(true);
  const [insights, setInsights] = React.useState<TaskInsights | null>(null);
  const [loadingInsights, setLoadingInsights] = React.useState(true);
  const [now, setNow] = React.useState(() => new Date());
  const { width, height } = useWindowDimensions();

  const circlePrimary = Math.min(width * 0.72, height * 0.48);
  const circleSecondary = Math.min(width * 0.78, height * 0.52);
  const cardMaxWidth = Math.min(width * 0.92, 540);
  const actionWidth = Math.min(width * 0.9, 480);
  const circleOffset = Math.max(height * 0.01, 10);

  const dynamicStyles = React.useMemo(
    () => ({
      mainContent: {
        minHeight: Math.max(height * 0.55, 320),
        paddingHorizontal: Math.max((width - cardMaxWidth) / 2, 0),
      },
      doListCircle: {
        width: circlePrimary,
        height: circlePrimary,
        top: height * 0.01 + circleOffset,
        left: -circlePrimary * 0.1,
        borderRadius: circlePrimary / 2,
      },
      buyListCircle: {
        width: circleSecondary,
        height: circleSecondary,
        top: height * 0.225+ circleOffset,
        right: -circleSecondary * 0.1,
        borderRadius: circleSecondary / 2,
        paddingTop: circleSecondary * 0.1,
        paddingHorizontal: circleSecondary * 0.09,
        paddingBottom: circleSecondary * 0.12,
      },
      taskStatusWrapper: {
        width: '100%',
        maxWidth: cardMaxWidth,
        alignSelf: 'center',
        paddingHorizontal: Math.max((cardMaxWidth - Math.min(width * 0.78, 420)) / 2, 0),
      },
      insightsSection: {
        width: '100%',
        paddingHorizontal: Math.max((width - cardMaxWidth) / 2, 16),
        alignSelf: 'center',
      },
      bottomActions: {
        paddingHorizontal: Math.max((width - actionWidth) / 2, 20),
      },
      completeButton: {
        width: actionWidth,
        alignSelf: 'center',
      },
    }),
    [cardMaxWidth, circlePrimary, circleSecondary, height, width, actionWidth, circleOffset],
  );

  useFocusEffect(
    React.useCallback(() => {
      let isActive = true;
      const loadTasks = async () => {
        setLoadingTasks(true);
        try {
          const today = new Date();
          const from = new Date(today);
          const to = new Date(today);
          from.setDate(from.getDate() - 365);
          to.setDate(to.getDate() + 365);
          const p_from = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}`;
          const p_to = `${to.getFullYear()}-${String(to.getMonth() + 1).padStart(2, '0')}-${String(to.getDate()).padStart(2, '0')}`;
          let data: any = null;
          let error: any = null;
          try {
            const resp = await supabase.rpc('get_do_tasks_window', { p_from, p_to });
            data = resp.data;
            error = resp.error;
          } catch (e: any) {
            error = e;
          }
          if (!isActive) return;
          if (error) {
            console.error('Failed to load tasks for home screen', error?.message || error);
            // Fallback to base table to keep home functional if RPC is missing
            try {
              const fb = await supabase
                .from('do_tasks')
                .select('id, title, due_date, start_time, estimate_minutes, notify_enabled, notify_at, completed_at, priority, repeat_interval, repeat_unit')
                .order('due_date', { ascending: true })
                .order('start_time', { ascending: true });
              if (!isActive) return;
              if (fb.error) {
                console.error('Fallback load failed', fb.error?.message || fb.error);
                setTasks([]);
                setLoadingInsights(false);
              } else {
                const rows = (fb.data ?? []) as RawTask[];
                setTasks(rows);
                try {
                  await syncTaskNotifications(rows);
                } catch (notifyError) {
                  console.warn('Failed to sync task notifications', notifyError);
                }
              }
            } catch (fallbackErr) {
              console.error('Fallback exception', fallbackErr);
              setTasks([]);
              setLoadingInsights(false);
            }
          } else {
            const rows = (data ?? []) as RawTask[];
            setTasks(rows);
            try {
              const real = rows.filter((r: any) => !r.is_virtual);
              await syncTaskNotifications(real);
            } catch (notifyError) {
              console.warn('Failed to sync task notifications', notifyError);
            }
            try {
              setLoadingInsights(true);
              const { data: insightData, error: insightError } = await supabase.rpc('get_do_task_insights');
              if (!isActive) return;
              if (insightError) {
                console.warn('Failed to load task insights', insightError);
              } else {
                setInsights(parseInsights(insightData));
              }
            } finally {
              if (isActive) setLoadingInsights(false);
            }
          }
        } finally {
          if (isActive) setLoadingTasks(false);
        }
      };
      loadTasks();
      return () => {
        isActive = false;
      };
    }, []),
  );
  React.useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);


  const { activeTask, upcomingTask, remainingMs } = React.useMemo<{
    activeTask: DerivedTask | null;
    upcomingTask: DerivedTask | null;
    remainingMs: number | null;
  }>(() => {
    const nowMs = now.getTime();
    let active: DerivedTask | null = null;
    let upcoming: DerivedTask | null = null;

    tasks.forEach((row) => {
      if (row.completed_at) return;
      const timing = getTaskTiming(row);
      if (!timing) return;
      const startMs = timing.start.getTime();
      const endMs = timing.end.getTime();

      if (timing.hasExplicitStart && startMs <= nowMs && nowMs < endMs) {
        if (!active || startMs < active.start.getTime()) {
          active = {
            id: row.id,
            title: row.title,
            start: timing.start,
            end: timing.end,
            hasExplicitStart: timing.hasExplicitStart,
          };
        }
        return;
      }

      if (startMs > nowMs) {
        if (!upcoming || startMs < upcoming.start.getTime()) {
          upcoming = {
            id: row.id,
            title: row.title,
            start: timing.start,
            end: timing.end,
            hasExplicitStart: timing.hasExplicitStart,
          };
        }
      } else if (!timing.hasExplicitStart) {
        const nextStart = timing.start.getTime();
        if (nextStart <= nowMs && (!upcoming || nextStart < upcoming.start.getTime())) {
          upcoming = {
            id: row.id,
            title: row.title,
            start: timing.start,
            end: timing.end,
            hasExplicitStart: timing.hasExplicitStart,
          };
        }
      }
    });

    let remaining: number | null = null;
    if (active) {
      remaining = active.end.getTime() - nowMs;
    }

    return { activeTask: active, upcomingTask: upcoming, remainingMs: remaining };
  }, [now, tasks]);

  const statusDetails = React.useMemo<StatusDetails>(() => {
    if (loadingTasks) {
      return { kind: 'loading' };
    }
    if (activeTask && remainingMs != null) {
      return {
        kind: 'active',
        title: activeTask.title,
        endTimeLabel: `Ends at ${formatTimeLabel(activeTask.end)}`,
        countdown: formatDuration(Math.max(0, remainingMs)),
      };
    }
    if (upcomingTask) {
      const startTimeLabel = upcomingTask.hasExplicitStart
        ? `Starts at ${formatTimeLabel(upcomingTask.start)}`
        : 'Start time not set';
      return {
        kind: 'upcoming',
        title: upcomingTask.title,
        startTimeLabel,
        dateLabel: formatDateLabel(upcomingTask.start),
      };
    }
    return { kind: 'none' };
  }, [activeTask, upcomingTask, loadingTasks, remainingMs]);

  const onLogout = React.useCallback(() => {
    Alert.alert('Sign out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.auth.signOut();
          if (error) {
            Alert.alert('Sign out failed', error.message);
            return;
          }
          try {
            await syncTaskNotifications([]);
          } catch (notifyError) {
            console.warn('Failed to clear task notifications after logout', notifyError);
          }
        },
      },
    ]);
  }, []);
  const showInsightsCard = loadingInsights || Boolean(insights);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1a1a1a" />
      <SafeAreaView edges={['top']}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={onLogout} style={styles.iconButton}>
            <MaterialIcons name="logout" size={24} color="#ffffff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Do-Buy & Split</Text>
          <View style={[styles.iconButton, { alignItems: 'flex-end' }]} />
        </View>

        {showInsightsCard ? (
          <View style={[styles.insightsSection, dynamicStyles.insightsSection]}>
            <View style={styles.insightsCard}>
              <View style={styles.insightsRow}>
                <View style={styles.insightMetric}>
                  <Text style={styles.insightLabel}>Active</Text>
                  <Text style={styles.insightValue}>{loadingInsights ? '--' : (insights?.active ?? '--')}</Text>
                </View>
                <View style={styles.insightMetric}>
                  <Text style={styles.insightLabel}>Overdue</Text>
                  <Text style={styles.insightValue}>{loadingInsights ? '--' : (insights?.overdue ?? '--')}</Text>
                </View>
                <View style={styles.insightMetric}>
                  <Text style={styles.insightLabel}>Streak</Text>
                  <Text style={styles.insightValue}>{loadingInsights ? '--' : (insights?.streak ?? '--')}</Text>
                </View>
              </View>
              <TouchableOpacity
                style={styles.insightsButton}
                onPress={onPressInsights}
                activeOpacity={0.85}
                disabled={loadingInsights}
              >
                <Text style={styles.insightsButtonText}>Open Task Insights</Text>
                <EvilIcons name="arrow-right" size={24} color="#1a1a1a" />
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </SafeAreaView>
      <View style={[styles.mainContent, dynamicStyles.mainContent]}>
        <TouchableOpacity
          style={[styles.doListCircle, dynamicStyles.doListCircle]}
          onPress={onPressBuyList}
          activeOpacity={0.85}
        >
          <Text style={styles.doListTitle}>Buy Smart</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.buyListCircle, dynamicStyles.buyListCircle]}
          onPress={onPressDoList}
          activeOpacity={0.85}
        >
          <View style={[styles.taskStatusWrapper, dynamicStyles.taskStatusWrapper]}>
            {statusDetails.kind === 'loading' ? (
              <Text style={[styles.statusText, styles.statusSoloText, styles.loadingStatusText]}>Loading tasks...</Text>
            ) : null}
            {statusDetails.kind === 'none' ? (
              <Text style={[styles.statusText, styles.statusSoloText]}>No tasks</Text>
            ) : null}
            {statusDetails.kind === 'upcoming' ? (
              <View style={styles.statusLines}>
                <Text style={styles.statusHeaderText}>Upcoming Task</Text>
                <Text numberOfLines={2} style={styles.statusTitleText}>{statusDetails.title}</Text>
                <Text style={styles.statusTimeText}>{statusDetails.startTimeLabel}</Text>
                <Text style={styles.statusMetaText}>{statusDetails.dateLabel}</Text>
              </View>
            ) : null}
            {statusDetails.kind === 'active' ? (
              <View style={styles.statusLines}>
                <Text style={styles.statusHeaderText}>Ongoing Task</Text>
                <Text numberOfLines={2} style={styles.statusTitleText}>{statusDetails.title}</Text>
                <Text style={styles.statusTimeText}>{statusDetails.endTimeLabel}</Text>
                <View style={styles.statusUnderline} />
                <Text style={styles.statusCountdownText}>{statusDetails.countdown}</Text>
              </View>
            ) : null}
          </View>
        </TouchableOpacity>
      </View>
      <View style={[styles.bottomActions, dynamicStyles.bottomActions]}>
        <TouchableOpacity
          style={[styles.completeButton, dynamicStyles.completeButton]}
          onPress={onPressSplit}
        >
          <Text style={styles.completeButtonText}>Split Bill</Text>
          <EvilIcons name="arrow-right" size={32} color="#ffffff" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function getTaskTiming(task: RawTask): { start: Date; end: Date; hasExplicitStart: boolean } | null {
  if (task.completed_at) return null;

  const durationMinutes = Math.max(Number(task.estimate_minutes) || 0, 1);


  let hasExplicitStart = false;
  let baseDate: Date | null = null;

  if (task.start_time && task.due_date) {
    const parts = task.due_date.split('-').map((value) => Number(value));
    if (parts.length === 3 && !parts.some((value) => Number.isNaN(value))) {
      const [year, month, day] = parts;
      const timeParts = task.start_time.split(':');
      const hour = Number(timeParts[0] ?? 0);
      const minute = Number(timeParts[1] ?? 0);
      const second = Number(timeParts[2] ?? 0);
      baseDate = new Date(year, month - 1, day, hour, minute, second, 0);
      if (!Number.isNaN(baseDate.getTime())) {
        hasExplicitStart = true;
      } else {
        baseDate = null;
      }
    }
  }

  if (!baseDate && task.notify_at) {
    const notify = new Date(task.notify_at);
    if (!Number.isNaN(notify.getTime())) {
      baseDate = notify;
      hasExplicitStart = true;
    }
  }

  if (!baseDate && task.due_date) {
    const parts = task.due_date.split('-').map((value) => Number(value));
    if (parts.length === 3 && !parts.some((value) => Number.isNaN(value))) {
      const [year, month, day] = parts;
      baseDate = new Date(year, month - 1, day, 9, 0, 0, 0);
    }
  }

  if (!baseDate || Number.isNaN(baseDate.getTime())) return null;

  const end = new Date(baseDate.getTime() + durationMinutes * 60 * 1000);
  return { start: baseDate, end, hasExplicitStart };
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function formatTimeLabel(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function formatDayLabel(date: Date): string {
  const today = startOfDay(new Date());
  const taskDay = startOfDay(date);
  const diffDays = Math.round((taskDay.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatDateLabel(date: Date): string {
  const dayLabel = formatDayLabel(date);
  if (dayLabel === 'Today' || dayLabel === 'Tomorrow') {
    return dayLabel;
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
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
      streak: 0,
    };
  }

  return {
    total: Number(payload.total) || 0,
    active: Number(payload.active) || 0,
    completed: Number(payload.completed) || 0,
    overdue: Number(payload.overdue) || 0,
    upcoming: Number(payload.upcoming) || 0,
    highPriority: Number(payload.highPriority) || 0,
    streak: Number(payload.streak) || 0,
  };
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1a1a1a' },
  headerRow: { paddingTop: 12, paddingBottom: 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  iconButton: { padding: 6, width: 44 },
  headerTitle: {
    color: '#ffffff',
    fontSize: 36,
    fontWeight: 'normal',
    fontFamily: 'Cookie-Regular',
  },
  mainContent: { flex: 1, position: 'relative', justifyContent: 'center' },
  doListCircle: { position: 'absolute', backgroundColor: '#ffffff', justifyContent: 'center', alignItems: 'center', zIndex: 1 },
  doListTitle: {
    color: '#002d9e',
    fontSize: 36,
    fontWeight: 'normal',
    textAlign: 'center',
    lineHeight: 56,
    fontFamily: 'Quicksand-Bold',
  },
  buyListCircle: {
    position: 'absolute',
    backgroundColor: '#002d9e',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2,
  },
  taskStatusWrapper: { width: '100%', flex: 1, alignItems: 'center', justifyContent: 'center' },
  statusLines: { marginTop: 20, alignItems: 'center', width: '100%' },
  statusText: {
    color: '#ffffff',
    fontSize: 36,
    fontWeight: 'normal',
    textAlign: 'center',
    lineHeight: 56,
    fontFamily: 'Quicksand-SemiBold',
    maxWidth: 260,
    alignSelf: 'center',
  },
  loadingStatusText: {
    fontSize: 24,
    lineHeight: 36,
  },
  statusHeaderText: {
    color: '#ffffff',
    fontSize: 20,
    fontFamily: 'Quicksand-Regular',
    textAlign: 'center',
    marginTop: 8,
  },
  statusTitleText: {
    color: '#ffffff',
    fontSize: 18,
    fontFamily: 'Quicksand-Bold',
    textAlign: 'center',
    marginTop: 10,
    maxWidth: 260,
    alignSelf: 'center',
  },
  statusMetaText: {
    color: '#ffffff',
    fontSize: 16,
    fontFamily: 'Quicksand-Regular',
    textAlign: 'center',
    marginTop: 8,
  },
  statusTimeText: {
    color: '#ffffff',
    fontSize: 28,
    fontFamily: 'Quicksand-SemiBold',
    textAlign: 'center',
    marginTop: 10,
  },
  statusCountdownText: {
    color: '#ffffff',
    fontSize: 26,
    fontFamily: 'Quicksand-SemiBold',
    textAlign: 'center',
    marginTop: 14,
  },
  statusSoloText: { marginTop: 24 },
  statusUnderline: { height: 2, width: '80%', backgroundColor: '#ffffff', marginTop: 10, alignSelf: 'center', borderRadius: 1 },
  bottomActions: { paddingBottom: 60, gap: 16 },
  completeButton: { backgroundColor: 'transparent', borderColor: '#ffffff', borderWidth: 1, borderRadius: 999, paddingVertical: 16, paddingHorizontal: 45, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  completeButtonText: { color: '#ffffff', fontSize: 18, fontWeight: 'normal', fontFamily: 'Quicksand-Bold' },
  insightsSection: {
    width: '100%',
    marginTop: 8,
    marginBottom: 6,
  },
  insightsCard: {
    backgroundColor: '#242424',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#2f2f2f',
    width: '100%',
  },
  insightsRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  insightMetric: { flex: 1, alignItems: 'center' },
  insightLabel: { color: '#9b9b9b', fontSize: 12, fontFamily: 'Quicksand-SemiBold' },
  insightValue: { color: '#ffffff', fontSize: 20, fontFamily: 'Quicksand-Bold', marginTop: 4 },
  insightsButton: { marginTop: 16, borderRadius: 999, backgroundColor: '#ffffff', paddingVertical: 10, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start' },
  insightsButtonText: { color: '#1a1a1a', fontSize: 13, fontFamily: 'Quicksand-SemiBold', marginRight: 8 },
});


















