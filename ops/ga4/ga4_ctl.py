#!/usr/bin/env python3
"""Deterministic GA4 configuration CLI (dump, diff, apply)."""

from __future__ import annotations

import argparse
import json
import os
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

import yaml
from google.analytics import admin_v1alpha, admin_v1beta
from google.api_core.exceptions import GoogleAPIError
from google.protobuf.field_mask_pb2 import FieldMask
from google.protobuf.json_format import MessageToDict

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_CONFIG_PATH = BASE_DIR / "config.yaml"
DEFAULT_SNAPSHOT_PATH = BASE_DIR / "state" / "snapshot.json"


@dataclass(frozen=True)
class PlannedAction:
    kind: str
    target: str
    summary: str
    payload: dict[str, Any]


def _load_yaml(path: Path) -> dict[str, Any]:
    if not path.exists():
        raise SystemExit(f"Missing config file: {path}")
    return yaml.safe_load(path.read_text(encoding="utf-8")) or {}


def _load_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        raise SystemExit(f"Missing snapshot file: {path}. Run `ga4_ctl.py dump` first.")
    return json.loads(path.read_text(encoding="utf-8"))


def _resolve_property_id(config: dict[str, Any], cli_property_id: str | None) -> str:
    raw = cli_property_id or str(config.get("property_id", ""))
    prop_id = raw.strip().removeprefix("properties/")
    if not prop_id:
        raise SystemExit("property_id is required in config.yaml or via --property-id")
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


def _write_snapshot(prop_id: str, snapshot_path: Path) -> None:
    parent = f"properties/{prop_id}"
    beta_client = admin_v1beta.AnalyticsAdminServiceClient()
    alpha_client = admin_v1alpha.AnalyticsAdminServiceClient()

    beta_data = _dump_v1beta(beta_client, parent)
    stream_names = [s["name"] for s in beta_data["data_streams"] if "name" in s]
    alpha_data = _dump_v1alpha(alpha_client, parent, stream_names)

    snapshot = {"property_id": prop_id, **beta_data, **alpha_data}
    snapshot_path.parent.mkdir(parents=True, exist_ok=True)
    snapshot_path.write_text(json.dumps(snapshot, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def _changed_fields(desired: dict[str, Any], current: dict[str, Any], keys: tuple[str, ...]) -> dict[str, tuple[Any, Any]]:
    return {
        k: (current.get(k), desired[k])
        for k in keys
        if k in desired and desired[k] != current.get(k)
    }


def _plan_property(config: dict[str, Any], snapshot: dict[str, Any]) -> list[PlannedAction]:
    desired = config.get("property") or {}
    current = snapshot.get("property") or {}
    changes = _changed_fields(
        desired, current, ("display_name", "time_zone", "currency_code", "industry_category")
    )
    if not changes:
        return []
    summary = ", ".join(f"{k}: {old!r} -> {new!r}" for k, (old, new) in changes.items())
    return [
        PlannedAction(
            kind="update_property",
            target=current["name"],
            summary=f"Update property ({summary})",
            payload={"fields": {k: new for k, (_, new) in changes.items()}},
        )
    ]


def _plan_retention(config: dict[str, Any], snapshot: dict[str, Any]) -> list[PlannedAction]:
    desired = config.get("data_retention_settings") or {}
    current = snapshot.get("data_retention_settings") or {}
    changes = _changed_fields(
        desired, current, ("event_data_retention", "reset_user_data_on_new_activity")
    )
    if not changes:
        return []
    summary = ", ".join(f"{k}: {old!r} -> {new!r}" for k, (old, new) in changes.items())
    return [
        PlannedAction(
            kind="update_data_retention",
            target=current["name"],
            summary=f"Update data retention ({summary})",
            payload={"fields": {k: new for k, (_, new) in changes.items()}},
        )
    ]


def _plan_streams(config: dict[str, Any], snapshot: dict[str, Any]) -> list[PlannedAction]:
    desired_map = config.get("data_streams") or {}
    by_mid = {
        s.get("web_stream_data", {}).get("measurement_id"): s
        for s in snapshot.get("data_streams", [])
        if s.get("web_stream_data", {}).get("measurement_id")
    }
    actions: list[PlannedAction] = []
    for mid, desired in desired_map.items():
        current = by_mid.get(mid)
        if not current:
            continue
        flat_current = {
            "display_name": current.get("display_name"),
            "default_uri": current.get("web_stream_data", {}).get("default_uri"),
        }
        changes = _changed_fields(desired, flat_current, ("display_name", "default_uri"))
        if changes:
            summary = ", ".join(f"{k}: {old!r} -> {new!r}" for k, (old, new) in changes.items())
            actions.append(
                PlannedAction(
                    kind="update_data_stream",
                    target=current["name"],
                    summary=f"Update stream {mid} ({summary})",
                    payload={"fields": {k: new for k, (_, new) in changes.items()}},
                )
            )
    return actions


def _plan_archives(config: dict[str, Any], snapshot: dict[str, Any]) -> list[PlannedAction]:
    actions: list[PlannedAction] = []

    if "custom_dimensions" in config:
        wanted_dims = {d["parameter_name"] for d in config["custom_dimensions"] or []}
        for dim in snapshot.get("custom_dimensions", []):
            if dim.get("parameter_name") not in wanted_dims:
                actions.append(
                    PlannedAction(
                        kind="archive_custom_dimension",
                        target=dim["name"],
                        summary=f"Archive custom dimension {dim['parameter_name']!r} ({dim.get('display_name')})",
                        payload={},
                    )
                )

    if "key_events" in config:
        wanted_events = set(config["key_events"] or [])
        for ev in snapshot.get("key_events", []):
            if ev.get("deletable") and ev.get("event_name") not in wanted_events:
                actions.append(
                    PlannedAction(
                        kind="delete_key_event",
                        target=ev["name"],
                        summary=f"Delete custom key event {ev['event_name']!r}",
                        payload={},
                    )
                )

    if "event_create_rules" in config:
        wanted_rules = set(config["event_create_rules"] or [])
        for rules in (snapshot.get("event_create_rules") or {}).values():
            if not isinstance(rules, list):
                continue
            for rule in rules:
                if rule.get("destination_event") not in wanted_rules:
                    actions.append(
                        PlannedAction(
                            kind="delete_event_create_rule",
                            target=rule["name"],
                            summary=f"Delete event create rule {rule['destination_event']!r}",
                            payload={},
                        )
                    )

    return actions


def _plan_custom_dimensions(
    config: dict[str, Any], snapshot: dict[str, Any]
) -> list[PlannedAction]:
    desired_dims = config.get("custom_dimensions") or []
    by_param = {
        d.get("parameter_name"): d
        for d in snapshot.get("custom_dimensions", [])
        if d.get("parameter_name")
    }
    parent = (snapshot.get("property") or {}).get("name") or (
        f"properties/{_resolve_property_id(config, None)}"
    )
    actions: list[PlannedAction] = []
    for desired in desired_dims:
        param = desired["parameter_name"]
        scope = desired.get("scope", "EVENT")
        current = by_param.get(param)
        if not current:
            actions.append(
                PlannedAction(
                    kind="create_custom_dimension",
                    target=parent,
                    summary=f"Create custom dimension {param!r} ({desired['display_name']}, {scope})",
                    payload={
                        "parameter_name": param,
                        "display_name": desired["display_name"],
                        "description": desired.get("description", ""),
                        "scope": scope,
                    },
                )
            )
            continue
        if current.get("scope") and current.get("scope") != scope:
            raise SystemExit(
                f"Cannot change scope for custom dimension {param!r}: "
                f"{current.get('scope')} -> {scope} (archive and recreate instead)"
            )
        changes = _changed_fields(desired, current, ("display_name", "description"))
        if changes:
            summary = ", ".join(f"{k}: {old!r} -> {new!r}" for k, (old, new) in changes.items())
            actions.append(
                PlannedAction(
                    kind="update_custom_dimension",
                    target=current["name"],
                    summary=f"Update custom dimension {param!r} ({summary})",
                    payload={"fields": {k: new for k, (_, new) in changes.items()}},
                )
            )
    return actions


def build_plan(config: dict[str, Any], snapshot: dict[str, Any]) -> list[PlannedAction]:
    return [
        *_plan_property(config, snapshot),
        *_plan_retention(config, snapshot),
        *_plan_streams(config, snapshot),
        *_plan_custom_dimensions(config, snapshot),
        *_plan_archives(config, snapshot),
    ]


def _apply_property(
    beta: admin_v1beta.AnalyticsAdminServiceClient, _alpha: Any, action: PlannedAction
) -> None:
    fields = action.payload["fields"]
    prop = admin_v1beta.Property(name=action.target, **fields)
    beta.update_property(property=prop, update_mask=FieldMask(paths=list(fields.keys())))


def _apply_retention(
    beta: admin_v1beta.AnalyticsAdminServiceClient, _alpha: Any, action: PlannedAction
) -> None:
    fields = action.payload["fields"]
    settings = admin_v1beta.DataRetentionSettings(name=action.target, **fields)
    beta.update_data_retention_settings(
        data_retention_settings=settings,
        update_mask=FieldMask(paths=list(fields.keys())),
    )


def _apply_stream(
    beta: admin_v1beta.AnalyticsAdminServiceClient, _alpha: Any, action: PlannedAction
) -> None:
    fields = action.payload["fields"]
    stream_kwargs: dict[str, Any] = {"name": action.target}
    mask_paths: list[str] = []
    if "display_name" in fields:
        stream_kwargs["display_name"] = fields["display_name"]
        mask_paths.append("display_name")
    if "default_uri" in fields:
        stream_kwargs["web_stream_data"] = admin_v1beta.DataStream.WebStreamData(
            default_uri=fields["default_uri"]
        )
        mask_paths.append("web_stream_data.default_uri")
    beta.update_data_stream(
        data_stream=admin_v1beta.DataStream(**stream_kwargs),
        update_mask=FieldMask(paths=mask_paths),
    )


def _apply_create_custom_dimension(
    beta: admin_v1beta.AnalyticsAdminServiceClient, _alpha: Any, action: PlannedAction
) -> None:
    p = action.payload
    dim = admin_v1beta.CustomDimension(
        parameter_name=p["parameter_name"],
        display_name=p["display_name"],
        description=p.get("description", ""),
        scope=p["scope"],
    )
    beta.create_custom_dimension(parent=action.target, custom_dimension=dim)


def _apply_update_custom_dimension(
    beta: admin_v1beta.AnalyticsAdminServiceClient, _alpha: Any, action: PlannedAction
) -> None:
    fields = action.payload["fields"]
    dim = admin_v1beta.CustomDimension(name=action.target, **fields)
    beta.update_custom_dimension(
        custom_dimension=dim,
        update_mask=FieldMask(paths=list(fields.keys())),
    )


def _apply_archive_dim(
    beta: admin_v1beta.AnalyticsAdminServiceClient, _alpha: Any, action: PlannedAction
) -> None:
    beta.archive_custom_dimension(name=action.target)


def _apply_delete_key_event(
    beta: admin_v1beta.AnalyticsAdminServiceClient, _alpha: Any, action: PlannedAction
) -> None:
    beta.delete_key_event(name=action.target)


def _apply_delete_event_rule(
    _beta: Any, alpha: admin_v1alpha.AnalyticsAdminServiceClient, action: PlannedAction
) -> None:
    alpha.delete_event_create_rule(name=action.target)


ACTION_HANDLERS: dict[str, Callable[[Any, Any, PlannedAction], None]] = {
    "update_property": _apply_property,
    "update_data_retention": _apply_retention,
    "update_data_stream": _apply_stream,
    "create_custom_dimension": _apply_create_custom_dimension,
    "update_custom_dimension": _apply_update_custom_dimension,
    "archive_custom_dimension": _apply_archive_dim,
    "delete_key_event": _apply_delete_key_event,
    "delete_event_create_rule": _apply_delete_event_rule,
}


def cmd_dump(args: argparse.Namespace) -> int:
    if not os.environ.get("GOOGLE_APPLICATION_CREDENTIALS"):
        print("Warning: GOOGLE_APPLICATION_CREDENTIALS is not set; using ADC.", file=sys.stderr)
    config = _load_yaml(Path(args.config)) if Path(args.config).exists() else {}
    prop_id = _resolve_property_id(config, args.property_id)
    out_path = Path(args.output)
    _write_snapshot(prop_id, out_path)
    print(f"Wrote GA4 snapshot for properties/{prop_id} to {out_path}")
    return 0


def cmd_diff(args: argparse.Namespace) -> int:
    config = _load_yaml(Path(args.config))
    snapshot = _load_json(Path(args.snapshot))
    actions = build_plan(config, snapshot)
    if not actions:
        print("No changes. Live snapshot matches config.yaml.")
        return 0
    print(f"Planned changes ({len(actions)}):")
    for idx, action in enumerate(actions, start=1):
        print(f"  {idx}. [{action.kind}] {action.summary}")
    return 0


def cmd_apply(args: argparse.Namespace) -> int:
    config = _load_yaml(Path(args.config))
    snapshot_path = Path(args.snapshot)
    snapshot = _load_json(snapshot_path)
    actions = build_plan(config, snapshot)
    if not actions:
        print("No changes to apply.")
        return 0

    mode = "EXECUTE" if args.execute else "DRY-RUN"
    print(f"[{mode}] {len(actions)} planned change(s):")
    for idx, action in enumerate(actions, start=1):
        print(f"  {idx}. [{action.kind}] {action.summary}")

    if not args.execute:
        print("\nDry-run only. Re-run with --execute to apply changes.")
        return 0

    beta_client = admin_v1beta.AnalyticsAdminServiceClient()
    alpha_client = admin_v1alpha.AnalyticsAdminServiceClient()
    for action in actions:
        handler = ACTION_HANDLERS[action.kind]
        handler(beta_client, alpha_client, action)
        print(f"Applied: {action.summary}")

    prop_id = _resolve_property_id(config, None)
    _write_snapshot(prop_id, snapshot_path)
    print(f"Refreshed snapshot at {snapshot_path}")
    return 0


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Deterministic GA4 configuration CLI.")
    subparsers = parser.add_subparsers(dest="command", required=True)

    dump_p = subparsers.add_parser("dump", help="Dump live GA4 property config to JSON.")
    dump_p.add_argument("--config", default=str(DEFAULT_CONFIG_PATH))
    dump_p.add_argument("--property-id", default=None)
    dump_p.add_argument("--output", default=str(DEFAULT_SNAPSHOT_PATH))
    dump_p.set_defaults(func=cmd_dump)

    diff_p = subparsers.add_parser("diff", help="Compare config.yaml against state/snapshot.json.")
    diff_p.add_argument("--config", default=str(DEFAULT_CONFIG_PATH))
    diff_p.add_argument("--snapshot", default=str(DEFAULT_SNAPSHOT_PATH))
    diff_p.set_defaults(func=cmd_diff)

    apply_p = subparsers.add_parser("apply", help="Apply diff to GA4 (dry-run by default).")
    apply_p.add_argument("--config", default=str(DEFAULT_CONFIG_PATH))
    apply_p.add_argument("--snapshot", default=str(DEFAULT_SNAPSHOT_PATH))
    mode_group = apply_p.add_mutually_exclusive_group()
    mode_group.add_argument("--dry-run", action="store_true", help="Print plan without mutating.")
    mode_group.add_argument("--execute", action="store_true", help="Execute mutations against GA4.")
    apply_p.set_defaults(func=cmd_apply)

    return parser


def main(argv: list[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
