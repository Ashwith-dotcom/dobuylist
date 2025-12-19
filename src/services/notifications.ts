import notifee, {
  AndroidImportance,
  AndroidVisibility,
  TimestampTrigger,
  TriggerType,
} from '@notifee/react-native';
import { Platform } from 'react-native';

export type TaskNotificationRecord = {
  id: string;
  title: string;
  due_date: string | null;
  start_time: string | null;
  estimate_minutes: number | null;
  notify_enabled?: boolean | null;
  notify_at?: string | null;
  completed_at?: string | null;
};

const CHANNEL_ID = 'do-task-reminders';
const NOTIFICATION_PREFIX = 'do-task';
const MIN_DELAY_MS = 5000;

let initialized = false;
let initializing: Promise<void> | null = null;

export async function initializeNotifications(): Promise<void> {
  if (initialized || initializing) {
    await initializing;
    return;
  }
  initializing = (async () => {
    try {
      await notifee.requestPermission();
    } catch (error) {
      console.warn('Notification permission request failed', error);
    }
    if (Platform.OS === 'android') {
      try {
        await notifee.createChannel({
          id: CHANNEL_ID,
          name: 'Task reminders',
          lights: true,
          vibration: true,
          importance: AndroidImportance.HIGH,
          visibility: AndroidVisibility.PUBLIC,
        });
      } catch (error) {
        console.warn('Failed to create notification channel', error);
      }
    }
    initialized = true;
  })();
  try {
    await initializing;
  } finally {
    initializing = null;
  }
}

async function ensureInitialized(): Promise<void> {
  if (!initialized) {
    await initializeNotifications();
  }
}

export async function scheduleTaskNotifications(task: TaskNotificationRecord): Promise<void> {
  await ensureInitialized();
  await cancelTaskNotifications(task.id);
  if (!task.notify_enabled || task.completed_at) return;

  const safeTitle = task.title?.trim() || 'Task';
  const { startDate, endDate } = computeSchedule(task);
  const now = Date.now();
  const requests: Array<Promise<string | void>> = [];

  if (startDate && startDate.getTime() - now >= MIN_DELAY_MS) {
    requests.push(
      notifee.createTriggerNotification(
        {
          id: buildStartId(task.id),
          title: 'Task starting',
          body: `"${safeTitle}" is starting now.`,
          android: {
            channelId: CHANNEL_ID,
            pressAction: { id: 'default' },
          },
        },
        {
          type: TriggerType.TIMESTAMP,
          timestamp: startDate.getTime(),
        } satisfies TimestampTrigger,
      ),
    );
  }

  if (endDate && endDate.getTime() - now >= MIN_DELAY_MS) {
    requests.push(
      notifee.createTriggerNotification(
        {
          id: buildEndId(task.id),
          title: 'Task time is up',
          body: `Time is up for "${safeTitle}".`,
          android: {
            channelId: CHANNEL_ID,
            pressAction: { id: 'default' },
          },
        },
        {
          type: TriggerType.TIMESTAMP,
          timestamp: endDate.getTime(),
        } satisfies TimestampTrigger,
      ),
    );
  }

  if (requests.length) {
    try {
      await Promise.all(requests);
    } catch (error) {
      console.warn('Failed to schedule notifications', error);
    }
  }
}

export async function cancelTaskNotifications(taskId: string): Promise<void> {
  await ensureInitialized();
  await notifee.cancelTriggerNotifications([buildStartId(taskId), buildEndId(taskId)]);
}

export async function syncTaskNotifications(tasks: TaskNotificationRecord[]): Promise<void> {
  await ensureInitialized();
  const expectedIds = new Set<string>();
  for (const task of tasks) {
    expectedIds.add(buildStartId(task.id));
    expectedIds.add(buildEndId(task.id));
    try {
      await scheduleTaskNotifications(task);
    } catch (error) {
      console.warn('Failed to schedule notifications for task', task.id, error);
    }
  }
  try {
    const scheduled = await notifee.getTriggerNotifications();
    const toCancel = scheduled
      .map((item) => item.id)
      .filter((id): id is string => Boolean(id) && id.startsWith(`${NOTIFICATION_PREFIX}-`) && !expectedIds.has(id));
    if (toCancel.length) {
      await notifee.cancelTriggerNotifications(toCancel);
    }
  } catch (error) {
    console.warn('Failed to reconcile scheduled notifications', error);
  }
}

function computeSchedule(task: TaskNotificationRecord): { startDate: Date | null; endDate: Date | null } {
  const startDate = buildStartDate(task);
  if (!startDate) return { startDate: null, endDate: null };
  const estimateMinutes = Number(task.estimate_minutes) || 0;
  const endDate = estimateMinutes > 0 ? new Date(startDate.getTime() + estimateMinutes * 60000) : null;
  return { startDate, endDate };
}

function buildStartDate(task: TaskNotificationRecord): Date | null {
  if (task.notify_at) {
    const notifyAt = new Date(task.notify_at);
    if (!Number.isNaN(notifyAt.getTime())) return notifyAt;
  }
  if (!task.due_date) return null;
  const dateParts = task.due_date.split('-').map((value) => Number(value));
  if (dateParts.length < 3 || dateParts.some((value) => Number.isNaN(value))) return null;
  const [year, month, day] = dateParts;
  let hour = 0;
  let minute = 0;
  if (task.start_time) {
    const [h, m] = task.start_time.split(':');
    hour = Number(h) || 0;
    minute = Number(m) || 0;
  }
  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function buildStartId(id: string): string {
  return `${NOTIFICATION_PREFIX}-${id}-start`;
}

function buildEndId(id: string): string {
  return `${NOTIFICATION_PREFIX}-${id}-end`;
}


