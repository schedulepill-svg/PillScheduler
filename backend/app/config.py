from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    bot_token: str
    webapp_url: str
    database_url: str
    cron_secret: str

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
