import { create } from 'zustand';
import type { HubConnection } from '@microsoft/signalr';
import {
  createNotificationConnection,
  ensureFreshAccessToken,
  isConnected,
  notificationDtoSchema,
  parseNotifications,
  type NotificationDto,
} from '@/lib/api/notifications';
import { useAuthStore } from '@/stores/authStore';

export type NotificationConnectionStatus = 'connecting' | 'connected' | 'offline';

const PAGE_SIZE = 50;
const RESTART_DELAYS = [5_000, 15_000, 30_000, 60_000];

function mergeById(incoming: NotificationDto[], current: NotificationDto[]) {
  const seen = new Set<string>();
  return [...incoming, ...current]
    .filter((n) => (seen.has(n.id) ? false : (seen.add(n.id), true)))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/**
 * Thông báo do FE tự tạo (vd. Manager có đơn nghỉ mới cần xử lý — BE chưa đẩy realtime loại này cho Manager).
 * Lưu theo tài khoản trong localStorage của trình duyệt; id bắt đầu bằng "local-", không gọi server khi đọc/xóa.
 */
const LOCAL_PREFIX = 'local-';
export const isLocalNotification = (id: string) => id.startsWith(LOCAL_PREFIX);
const localKey = (userId: string) => `wardmate.localNotifications.${userId}`;
function readLocal(userId: string | null): NotificationDto[] {
  if (!userId) return [];
  try { return parseNotifications(JSON.parse(localStorage.getItem(localKey(userId)) || '[]')); } catch { return []; }
}
function writeLocal(userId: string | null, items: NotificationDto[]) {
  if (!userId) return;
  try { localStorage.setItem(localKey(userId), JSON.stringify(items.slice(0, 100))); } catch { /* bộ nhớ trình duyệt đầy/bị chặn: vẫn hiện trong phiên */ }
}
const localUnread = (userId: string | null) => readLocal(userId).filter((n) => !n.isRead).length;

interface NotificationStore {
  items: NotificationDto[];
  recipientId: string | null;
  unreadCount: number;
  status: NotificationConnectionStatus;
  connection: HubConnection | null;
  
  onNotificationReceived?: (notification: NotificationDto) => void;
  setOnNotificationReceived: (cb?: (notification: NotificationDto) => void) => void;

  connect: () => void;
  disconnect: () => void;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  deleteNotification: (id: string) => void;
  /** Thêm thông báo FE tự tạo (id phải bắt đầu bằng "local-"); bỏ qua nếu đã có. Bật toast qua onNotificationReceived. */
  addLocalNotification: (notification: Omit<NotificationDto, 'isRead'>) => void;
}

let activeConnection: HubConnection | null = null;
/** Tài khoản sở hữu kết nối hiện tại. Đổi tài khoản trên cùng tab phải dựng kết nối mới bằng token mới. */
let activeUserId: string | null = null;
let restartTimer: number | undefined;
let restartAttempt = 0;
let bulkMarkingDepth = 0;

/** Dừng kết nối hiện tại; mọi callback của kết nối đó tự bỏ qua vì không còn là `activeConnection`. */
function disposeActiveConnection() {
  window.clearTimeout(restartTimer);
  restartTimer = undefined;
  restartAttempt = 0;
  const previous = activeConnection;
  activeConnection = null;
  activeUserId = null;
  if (previous) void previous.stop().catch(() => undefined);
}

export const useNotificationStore = create<NotificationStore>((set, get) => ({
  items: [],
  recipientId: null,
  unreadCount: 0,
  status: 'offline',
  connection: null,
  onNotificationReceived: undefined,

  setOnNotificationReceived: (cb) => {
    set({ onNotificationReceived: cb });
  },

  connect: () => {
    const userId = useAuthStore.getState().user?.id ?? null;
    if (!userId) return;
    // Cùng tài khoản và kết nối còn sống (đang chạy hoặc đang tự thử lại) thì giữ nguyên.
    if (activeConnection && activeUserId === userId) {
      return;
    }

    // Đăng xuất rồi đăng nhập tài khoản khác trên cùng tab (không tải lại): đóng kết nối của phiên trước,
    // xóa danh sách và bộ đếm, rồi mới dựng kết nối mới bằng token mới.
    disposeActiveConnection();

    const connection = createNotificationConnection();
    activeConnection = connection;
    activeUserId = userId;
    // Callback trễ của kết nối đã bị thay thế không được ghi vào store của tài khoản mới.
    const isDisposed = () => activeConnection !== connection;
    set({ connection, recipientId: userId, status: 'connecting', items: readLocal(userId), unreadCount: localUnread(userId) });

    const loadInitialData = async () => {
      const [list, count] = await Promise.all([
        connection.invoke('GetNotifications', 1, PAGE_SIZE),
        connection.invoke<number>('GetUnreadCount'),
      ]);
      if (isDisposed()) return;
      const parsed = parseNotifications(list);
      set({
        items: mergeById(parsed, readLocal(userId)),
        unreadCount: (typeof count === 'number' ? count : parsed.filter((x) => !x.isRead).length) + localUnread(userId),
      });
    };

    const start = async () => {
      if (isDisposed()) return;
      window.clearTimeout(restartTimer);
      set({ status: 'connecting' });

      try {
        if (restartAttempt > 0) {
          await ensureFreshAccessToken();
        }
        if (!isConnected(connection)) {
          await connection.start();
        }
        restartAttempt = 0;
        if (isDisposed()) return;

        await loadInitialData();
        if (!isDisposed()) {
          set({ status: 'connected' });
        }
      } catch {
        if (isDisposed()) return;
        set({ status: 'offline' });
        const delay = RESTART_DELAYS[Math.min(restartAttempt, RESTART_DELAYS.length - 1)];
        restartAttempt += 1;
        restartTimer = window.setTimeout(() => void start(), delay);
      }
    };

    // Bộ nhớ đệm chống trùng sự kiện trong vòng 4 giây (de-duplication)
    // Tránh trường hợp Backend SignalR broadcast vào nhiều group (User + Ward + Role) khiến Client nhận nhiều toast trùng nhau
    const recentEvents = new Map<string, number>();

    connection.on('ReceiveNotification', (value: unknown) => {
      if (isDisposed()) return;
      const parsed = notificationDtoSchema.safeParse(value);
      if (parsed.success) {
        const incoming = parsed.data;
        const now = Date.now();
        for (const [key, time] of recentEvents.entries()) {
          if (now - time > 10_000) recentEvents.delete(key);
        }

        const dedupKey = `${incoming.id}_${incoming.applicationId || ''}_${incoming.title}`;
        const isDuplicate = recentEvents.has(dedupKey);
        recentEvents.set(dedupKey, now);

        set((state) => ({
          items: mergeById([incoming], state.items),
          unreadCount: incoming.isRead || isDuplicate ? state.unreadCount : state.unreadCount + 1,
        }));

        if (!isDuplicate) {
          const cb = get().onNotificationReceived;
          if (cb) {
            cb(incoming);
          }
        }
      }
    });

    connection.on('UpdateUnreadCount', (value: unknown) => {
      if (isDisposed()) return;
      // Đang đánh dấu tất cả: bỏ qua số đếm trung gian, sẽ đối chiếu một lần khi xong
      if (bulkMarkingDepth > 0) return;
      if (typeof value === 'number') {
        set({ unreadCount: value + localUnread(activeUserId) });
      }
    });

    connection.onreconnecting(() => {
      if (!isDisposed()) set({ status: 'connecting' });
    });

    connection.onreconnected(() => {
      if (isDisposed()) return;
      void start();
    });

    connection.onclose(() => {
      if (isDisposed()) return;
      set({ status: 'offline' });
      restartAttempt = Math.max(restartAttempt, 1);
      restartTimer = window.setTimeout(() => void start(), RESTART_DELAYS[0]);
    });

    void start();
  },

  disconnect: () => {
    disposeActiveConnection();
    set({
      connection: null,
      recipientId: null,
      status: 'offline',
      items: [],
      unreadCount: 0,
    });
  },

  markRead: async (id: string) => {
    if (isLocalNotification(id)) {
      const userId = get().recipientId;
      writeLocal(userId, readLocal(userId).map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      set((state) => {
        const wasUnread = state.items.some((n) => n.id === id && !n.isRead);
        return { items: state.items.map((n) => (n.id === id ? { ...n, isRead: true } : n)), unreadCount: wasUnread ? Math.max(0, state.unreadCount - 1) : state.unreadCount };
      });
      return;
    }
    const conn = activeConnection;
    if (!conn || !isConnected(conn)) throw new Error('Chưa kết nối được thông báo. Vui lòng thử lại.');
    await conn.invoke('MarkRead', id);
    set((state) => ({
      items: state.items.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
      unreadCount: Math.max(0, state.unreadCount - 1),
    }));
    await conn.invoke<number>('GetUnreadCount').then((count) => {
      if (typeof count === 'number') set({ unreadCount: count + localUnread(activeUserId) });
    }).catch(() => undefined);
  },

  markAllRead: async () => {
    const localOwner = get().recipientId, locals = readLocal(localOwner), localCount = locals.filter((n) => !n.isRead).length;
    if (localCount) {
      writeLocal(localOwner, locals.map((n) => ({ ...n, isRead: true })));
      set((state) => ({ items: state.items.map((n) => (isLocalNotification(n.id) ? { ...n, isRead: true } : n)), unreadCount: Math.max(0, state.unreadCount - localCount) }));
    }
    const conn = activeConnection;
    if (!conn || !isConnected(conn)) throw new Error('Chưa kết nối được thông báo. Vui lòng thử lại.');
    const { items, unreadCount } = get();
    // Còn thông báo chưa đọc ở trang chưa tải về thì chuông vẫn > 0 dù danh sách đang hiển thị đã đọc hết
    if (unreadCount <= 0 && !items.some((n) => !n.isRead)) return;
    // NOTIFY-READALL-01: một lệnh MarkAllRead(before) thay cho vòng lặp MarkRead từng thông báo.
    // `before` = thời điểm của thông báo mới nhất đang hiển thị (danh sách xếp mới nhất trước), để
    // thông báo đến sau lúc bấm vẫn chưa đọc và không phụ thuộc đồng hồ máy người dùng bị lệch.
    const before = items[0]?.createdAt ?? new Date().toISOString();
    const cutoff = Date.parse(before);
    const previous = items;
    bulkMarkingDepth += 1;
    // Cập nhật lạc quan: đánh dấu các mục đang hiển thị có createdAt <= before
    set((state) => ({
      items: state.items.map((n) => (!n.isRead && Date.parse(n.createdAt) <= cutoff ? { ...n, isRead: true } : n)),
    }));
    try {
      await conn.invoke<number>('MarkAllRead', before);
    } catch (error) {
      // Hoàn lại trạng thái cũ nếu server chưa đánh dấu được
      set({ items: previous });
      throw error instanceof Error ? error : new Error('Chưa đánh dấu được thông báo. Vui lòng thử lại.');
    } finally {
      bulkMarkingDepth -= 1;
    }
    // Server đã phát UpdateUnreadCount; đối chiếu lại một lần cho chắc (thông báo mới đến sau `before` vẫn được đếm)
    await conn.invoke<number>('GetUnreadCount').then((count) => {
      if (typeof count === 'number') set({ unreadCount: count + localUnread(activeUserId) });
    }).catch(() => undefined);
  },

  addLocalNotification: (input) => {
    const userId = get().recipientId ?? useAuthStore.getState().user?.id ?? null;
    if (!userId || !isLocalNotification(input.id)) return;
    const stored = readLocal(userId);
    if (stored.some((n) => n.id === input.id)) return;
    const notification: NotificationDto = { ...input, isRead: false };
    writeLocal(userId, [notification, ...stored]);
    set((state) => ({ items: mergeById([notification], state.items), unreadCount: state.unreadCount + 1 }));
    get().onNotificationReceived?.(notification);
  },

  deleteNotification: (id: string) => {
    set((state) => {
      const target = state.items.find((x) => x.id === id);
      const wasUnread = target ? !target.isRead : false;
      if (isLocalNotification(id)) writeLocal(state.recipientId, readLocal(state.recipientId).filter((n) => n.id !== id));
      return {
        items: state.items.filter((x) => x.id !== id),
        unreadCount: wasUnread ? Math.max(0, state.unreadCount - 1) : state.unreadCount,
      };
    });
  },
}));
