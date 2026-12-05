#!/usr/bin/env python3
"""Deterministic GA4 configuration CLI (dump, diff, apply)."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any, Callable

import yaml
from google.analytics import admin_v1alpha, admin_v1beta
from google.api_core.exceptions import GoogleAPIError
from google.protobuf.json_format import MessageToDict

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_CONFIG_PATH = BASE_DIR / "config.yaml"
DEFAULT_SNAPSHOT_PATH = BASE_DIR / "state" / "snapshot.json"


def _load_property_id(config_path: Path, cli_property_id: str | None) -> str:
    if cli_property_id:
        return cli_property_id.removeprefix("properties/")
    if not config_path.exists():
        raise SystemExit(f"Missing config file: {config_path}")
    data = yaml.safe_load(config_path.read_text(encoding="utf-8")) or {}
    prop_id = str(data.get("property_id", "")).strip().removeprefix("properties/")
    if not prop_id:
        raise SystemExit(f"property_id is required in {config_path}")
    return prop_id


def _to_dict(message: Any) -> dict[str, Any]:
    raw_pb = getattr(message, "_pb", message)
    return MessageToDict(raw_pb, preserving_proto_field_name=True)


def _safe_collect(label: str, fn: Callable[[], Any]) -> Any:
    try:
        return fn()
    except GoogleAPIError as exc:
        return {"_error": f"{label}: {exc.message}"}


def _dump_v1beta(client: admin_v1beta.AnalyticsAdminServiceClient, parent: str) -> dict[str, Any]:
    streams = [_to_dict(s) for s in client.list_data_streams(parent=parent)]
    stream_details = {
        s["name"]: {
            "measurement_protocol_secrets": _safe_collect(
                "measurement_protocol_secrets",
                lambda name=s["name"]: [
                    _to_dict(m) for m in client.list_measurement_protocol_secrets(parent=name)
                ],
            ),
        }
        for s in streams
        if "name" in s
    }

    return {
        "property": _to_dict(client.get_property(name=parent)),
        "data_retention_settings": _safe_collect(
            "data_retention_settings",
            lambda: _to_dict(
                client.get_data_retention_settings(name=f"{parent}/dataRetentionSettings")
            ),
        ),
        "data_streams": streams,
        "stream_details": stream_details,
        "custom_dimensions": [
            _to_dict(d) for d in client.list_custom_dimensions(parent=parent)
        ],
        "custom_metrics": [_to_dict(m) for m in client.list_custom_metrics(parent=parent)],
        "key_events": [_to_dict(k) for k in client.list_key_events(parent=parent)],
        "google_ads_links": [_to_dict(g) for g in client.list_google_ads_links(parent=parent)],
    }


def _dump_v1alpha(
    client: admin_v1alpha.AnalyticsAdminServiceClient,
    parent: str,
    stream_names: list[str],
) -> dict[str, Any]:
    event_create_rules = {
        name: _safe_collect(
            "event_create_rules",
            lambda n=name: [_to_dict(r) for r in client.list_event_create_rules(parent=n)],
        )
        for name in stream_names
    }
    return {
        "audiences": _safe_collect(
            "audiences", lambda: [_to_dict(a) for a in client.list_audiences(parent=parent)]
        ),
        "event_create_rules": event_create_rules,
    }


def cmd_dump(args: argparse.Namespace) -> int:
    if not os.environ.get("GOOGLE_APPLICATION_CREDENTIALS"):
        print(
            "Warning: GOOGLE_APPLICATION_CREDENTIALS is not set; falling back to ADC.",
            file=sys.stderr,
        )

    prop_id = _load_property_id(Path(args.config), args.property_id)
    parent = f"properties/{prop_id}"

    beta_client = admin_v1beta.AnalyticsAdminServiceClient()
    alpha_client = admin_v1alpha.AnalyticsAdminServiceClient()

    beta_data = _dump_v1beta(beta_client, parent)
    stream_names = [s["name"] for s in beta_data["data_streams"] if "name" in s]
    alpha_data = _dump_v1alpha(alpha_client, parent, stream_names)

    snapshot = {
        "property_id": prop_id,
        **beta_data,
        **alpha_data,
    }

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(snapshot, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"Wrote GA4 snapshot for {parent} to {out_path}")
    return 0


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Deterministic GA4 configuration CLI.")
    subparsers = parser.add_subparsers(dest="command", required=True)

    dump_parser = subparsers.add_parser("dump", help="Dump live GA4 property config to JSON.")
    dump_parser.add_argument(
        "--config",
        default=str(DEFAULT_CONFIG_PATH),
        help=f"Path to config.yaml (default: {DEFAULT_CONFIG_PATH})",
    )
    dump_parser.add_argument(
        "--property-id",
        default=None,
        help="Override property_id from config.yaml",
    )
    dump_parser.add_argument(
        "--output",
        default=str(DEFAULT_SNAPSHOT_PATH),
        help=f"Snapshot output path (default: {DEFAULT_SNAPSHOT_PATH})",
    )
    dump_parser.set_defaults(func=cmd_dump)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
