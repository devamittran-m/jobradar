"""Registry of all source adapters."""
from __future__ import annotations

from app.config import Settings
from app.sources.aggregators import ArbeitnowAdapter, HimalayasAdapter, JobicyAdapter, RemoteOKAdapter, RemotiveAdapter
from app.sources.ashby import AshbyAdapter
from app.sources.base import SourceAdapter
from app.sources.greenhouse import GreenhouseAdapter
from app.sources.lever import LeverAdapter
from app.sources.recruitee import RecruiteeAdapter
from app.sources.smartrecruiters import SmartRecruitersAdapter
from app.sources.unavailable import UNAVAILABLE_SOURCES
from app.sources.websearch import BraveSearchAdapter, TavilyAdapter
from app.sources.workable import WorkableAdapter

ATS_ADAPTERS: dict[str, SourceAdapter] = {
    a.key: a
    for a in (GreenhouseAdapter(), LeverAdapter(), AshbyAdapter(), WorkableAdapter(), SmartRecruitersAdapter(), RecruiteeAdapter())
}
AGGREGATOR_ADAPTERS: dict[str, SourceAdapter] = {
    a.key: a for a in (RemotiveAdapter(), RemoteOKAdapter(), HimalayasAdapter(), JobicyAdapter(), ArbeitnowAdapter())
}
WEB_SEARCH_ADAPTERS: dict[str, SourceAdapter] = {a.key: a for a in (BraveSearchAdapter(), TavilyAdapter())}

SEARCHABLE: dict[str, SourceAdapter] = {**ATS_ADAPTERS, **AGGREGATOR_ADAPTERS, **WEB_SEARCH_ADAPTERS}


def get_adapter(key: str) -> SourceAdapter | None:
    return SEARCHABLE.get(key)


def all_source_info(settings: Settings) -> list[dict]:
    return [a.info(settings) for a in SEARCHABLE.values()] + [u.info(settings) for u in UNAVAILABLE_SOURCES]


def default_source_keys(settings: Settings) -> list[str]:
    return [k for k, a in SEARCHABLE.items() if a.default_enabled and a.is_configured(settings)[0]]
