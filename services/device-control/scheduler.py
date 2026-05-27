"""
@nhom      : cuaLot-system / Device Control Service
@chucnang  : APScheduler — lên lịch bật/tắt relay tự động
             Đọc relay_schedule từ PostgreSQL và thêm vào scheduler
             Hỗ trợ cron expression
@lienquan  : services/device-control/main.py, services/device-control/db.py
@alias     : scheduler, apscheduler, cron, schedule, auto
"""

import logging
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger

logger = logging.getLogger(__name__)


class RelayScheduler:
    def __init__(self, controller):
        self._controller = controller
        self._scheduler  = AsyncIOScheduler()

    async def start(self, db):
        """Khởi động scheduler và load schedules từ DB"""
        self._db = db
        await self._load_jobs(db)
        self._scheduler.start()
        logger.info("[Scheduler] APScheduler khởi động OK")

    def stop(self):
        if self._scheduler.running:
            self._scheduler.shutdown(wait=False)

    async def reload(self, db):
        """Xóa tất cả jobs cũ và load lại từ DB"""
        self._scheduler.remove_all_jobs()
        await self._load_jobs(db)
        logger.info("[Scheduler] Reload jobs OK")

    async def _load_jobs(self, db):
        """Load relay_schedule từ PostgreSQL, thêm cron jobs"""
        schedules = await db.list_all_schedules()
        for sch in schedules:
            if not sch.get("enabled"):
                continue

            device_id    = sch["device_id"]
            channel      = sch["channel"]
            cron_on      = sch["cron_on"]
            cron_off     = sch["cron_off"]
            schedule_id  = str(sch["id"])

            # Job bật relay
            self._scheduler.add_job(
                self._controller.send_relay,
                CronTrigger.from_crontab(cron_on),
                args=[device_id, channel, "on"],
                id=f"{schedule_id}_on",
                replace_existing=True,
                name=f"{device_id} relay{channel} ON",
            )

            # Job tắt relay
            self._scheduler.add_job(
                self._controller.send_relay,
                CronTrigger.from_crontab(cron_off),
                args=[device_id, channel, "off"],
                id=f"{schedule_id}_off",
                replace_existing=True,
                name=f"{device_id} relay{channel} OFF",
            )

            logger.info(
                f"[Scheduler] {device_id} relay{channel} — ON: {cron_on}, OFF: {cron_off}"
            )
