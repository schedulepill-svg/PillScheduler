from datetime import timedelta

INVITE_TTL_DAYS = 7
INVITE_TTL = timedelta(days=INVITE_TTL_DAYS)
INVITE_TOKEN_PREFIX = "invite_"
ACCEPT_INVITE_CALLBACK_PREFIX = "acc_inv:"
SAVE_CONTACT_CALLBACK_PREFIX = "save_c:"
TELEGRAM_CALLBACK_DATA_MAX_BYTES = 64
DEFAULT_CONTACT_NAME = "Без имени"

DEFAULT_API_BASE_URL = "https://pillscheduler.onrender.com"
DEFAULT_WEBAPP_URL = "https://pillscheduler.onrender.com"
DEFAULT_TIMEZONE = "Asia/Almaty"
TELEGRAM_SEND_TIMEOUT_SECONDS = 8.0
BOT_API_TIMEOUT_SECONDS = 12.0
BOT_API_MAX_RETRIES = 1
DAILY_REPEAT_STEP = timedelta(days=1)
DEFAULT_BRANCH_USER_REPLY = "Ответ принят."

STATUS_LABELS: dict[str, str] = {
    "waiting": "Ожидает отметки",
    "answered": "Выполнено",
    "expired": "Просрочено",
    "cancelled": "Остановлено",
}

DB_POOL_SIZE = 5
DB_MAX_OVERFLOW = 10
DB_POOL_RECYCLE_SECONDS = 1800
DB_SSL_DEFAULT = "1"
DB_SSL_VERIFY_DEFAULT = "0"
DB_DISABLE_STATEMENT_CACHE_FLAG = "1"

DEFAULT_PAGES_ORIGIN = "https://schedulepill-svg.github.io"
DEFAULT_DEV_ORIGIN = "http://localhost:5173"
RUN_BOT_IN_API_DEFAULT = "true"
STATIC_ASSET_CACHE_CONTROL = "public, max-age=31536000, immutable"
HTML_CACHE_CONTROL = "no-cache"
API_TITLE = "PillScheduler API"


REMINDER_KIND_MAX_LEN = 16
REPEAT_MODE_MAX_LEN = 16

DEFAULT_REMINDER_KIND = "reminder"
DEFAULT_REPEAT_MODE = "once"
DEFAULT_REMINDER_STATUS = "waiting"
DEFAULT_BRANCH_SORT_ORDER = 0
DEFAULT_ALLOW_MANUAL_NUMBER = False
DEFAULT_REPORT_SENT = False


MIN_NON_EMPTY_STR_LEN = 1
DEFAULT_REPORT_NOTE = ""

DEFAULT_MAX_AGE_SECONDS = 86400
AUTH_DATE_FUTURE_SKEW_SECONDS = 60
STRICT_INIT_DATA_FLAG = "1"

INVITE_DEEP_LINK_TEMPLATE = "https://t.me/{bot_username}?start={prefix}{token}"


INVITE_ACCEPT_API_PATH = "/api/contacts/invites/accept"
INVITE_SAVE_API_PATH = "/api/contacts/invites/save"
BOT_API_RETRY_STATUS_CODES: tuple[int, ...] = (502, 503, 504)

BOT_READY_MESSAGE = "PillScheduler готов к работе."
BOT_NETWORK_ERROR_MESSAGE = (
    "Не удалось выполнить действие из-за ошибки связи с сервером. Попробуйте ещё раз."
)

BOT_LOGGER_NAME = "pillscheduler.bot"
LOG_FORMAT = "%(asctime)s %(levelname)s %(name)s: %(message)s"
DROP_PENDING_UPDATES_ON_POLLING = False


ASYNC_PG_SCHEME = "postgresql+asyncpg://"
POSTGRES_IGNORED_QUERY_PARAMS = frozenset({"sslmode", "channel_binding"})
STATEMENT_CACHE_DISABLED_SIZE = 0

TRUTHY_ENV_VALUES: tuple[str, ...] = ("1", "true", "yes", "on")
BOT_POLLING_TASK_NAME = "pillscheduler-bot-polling"
API_ROUTE_PREFIX = "api"
HEALTH_ENDPOINT_PATH = "/health"
HEALTH_OK_RESPONSE: dict[str, str] = {"status": "ok"}

TABLE_CONTACTS = "contacts"
TABLE_CONTACT_INVITES = "contact_invites"
TABLE_REMINDERS = "reminders"
TABLE_REMINDER_BRANCHES = "reminder_branches"

UQ_OWNER_RECIPIENT = "uq_owner_recipient"
IX_CONTACTS_OWNER_CREATED = "ix_contacts_owner_created"
IX_CONTACT_INVITES_OWNER = "ix_contact_invites_owner"
IX_REMINDERS_OWNER_CREATED = "ix_reminders_owner_created"
IX_REMINDERS_RECIPIENT_CREATED = "ix_reminders_recipient_created"
IX_REMINDERS_STATUS_DEADLINE = "ix_reminders_status_deadline"
IX_REMINDERS_REMIND_AT = "ix_reminders_remind_at"
IX_REMINDER_BRANCHES_REMINDER_ORDER = "ix_reminder_branches_reminder_order"

REMINDER_KIND_REMINDER = "reminder"
REMINDER_KIND_SCHEDULE = "schedule"

REPEAT_MODE_ONCE = "once"
REPEAT_MODE_DAILY = "daily"

REMINDER_STATUS_WAITING = "waiting"
REMINDER_STATUS_ANSWERED = "answered"
REMINDER_STATUS_EXPIRED = "expired"
REMINDER_STATUS_CANCELLED = "cancelled"

ORM_MODEL_CONFIG: dict[str, object] = {"from_attributes": True}

WEBAPP_DATA_HMAC_KEY = b"WebAppData"
INIT_DATA_HASH_KEY = "hash"
INIT_DATA_AUTH_DATE_KEY = "auth_date"
INIT_DATA_USER_KEY = "user"
INIT_DATA_USER_ID_KEY = "id"
