"""Train the Random Forest activity model.

Evaluation no longer uses a random window split (adjacent, overlapping windows leak
information and inflate accuracy). Instead:
  * If every class has >= 2 recording sessions -> session-grouped cross-validation
    (StratifiedGroupKFold): windows of one session are never in train and test together.
  * Otherwise -> chronological split inside each session (first 75% train, last 25% test,
    with a 1-window gap) and a warning to record more sessions.
The final model is fitted on all data and saved together with its feature list.

Usage: python SERVER/train_model.py   (from the project root)
"""
from datetime import datetime
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
from sklearn.model_selection import StratifiedGroupKFold

try:
    from .features import FEATURE_NAMES, FEATURE_VERSION
except ImportError:  # executed as a script
    from features import FEATURE_NAMES, FEATURE_VERSION

BASE = Path(__file__).resolve().parent.parent
DATA = BASE / "DATA" / "training_features.csv"
MODEL_DIR = BASE / "models"
MODEL_PATH = MODEL_DIR / "activity_model.joblib"
BASE_REQUIRED = ["SITTING", "STANDING", "WALKING"]
ALL_CLASSES = ["SITTING", "STANDING", "WALKING", "NOT_WORN"]
MIN_WINDOWS = 10


class TrainingError(Exception):
    pass


def _new_model():
    return RandomForestClassifier(
        n_estimators=300,
        max_depth=16,
        min_samples_leaf=2,
        class_weight="balanced",
        random_state=42,
        n_jobs=1,
    )


def _chronological_split(df):
    train_idx, test_idx = [], []
    for _, grp in df.sort_values("window_ts").groupby("session_id"):
        idx = list(grp.index)
        if len(idx) < 4:
            train_idx += idx
            continue
        cut = int(len(idx) * 0.75)
        train_idx += idx[:max(1, cut - 1)]  # 1-window gap (50% overlap)
        test_idx += idx[cut:]
    return train_idx, test_idx


def _evaluate_df(df):
    """Run session-grouped CV (or chronological split fallback) without modifying saved artifacts."""
    counts = df["label"].value_counts()
    missing = [c for c in BASE_REQUIRED if counts.get(c, 0) == 0]
    if missing:
        raise TrainingError(f"Missing classes: {missing}. Collect baseline classes first.")
    active_classes = sorted(list(set(counts.index).intersection(ALL_CLASSES)))
    if any(counts.get(c, 0) < MIN_WINDOWS for c in active_classes):
        raise TrainingError(f"Need at least {MIN_WINDOWS} windows per class. Aim for 50-100+ per class.")

    X = df[FEATURE_NAMES].fillna(0).to_numpy()
    y = df["label"].astype(str).to_numpy()
    groups = df["session_id"].astype(str).to_numpy()
    sessions_per_class = df.groupby("label")["session_id"].nunique()

    min_sessions = int(min(sessions_per_class.get(c, 0) for c in active_classes))
    if min_sessions >= 2:
        n_splits = min(5, min_sessions)
        cv = StratifiedGroupKFold(n_splits=n_splits, shuffle=True, random_state=42)
        y_true, y_pred = [], []
        for tr, te in cv.split(X, y, groups):
            m = _new_model().fit(X[tr], y[tr])
            y_true += list(y[te])
            y_pred += list(m.predict(X[te]))
        method = f"Session-grouped {n_splits}-fold CV (no session in both train and test)"
    else:
        tr, te = _chronological_split(df)
        if not te:
            raise TrainingError("Sessions too short to evaluate. Record longer sessions.")
        m = _new_model().fit(X[tr], y[tr])
        y_true, y_pred = list(y[te]), list(m.predict(X[te]))
        method = ("Chronological split within sessions. WARNING: record >= 2 separate "
                  "sessions per class for a trustworthy (session-grouped) evaluation.")

    acc = float(accuracy_score(y_true, y_pred))
    cm = confusion_matrix(y_true, y_pred, labels=active_classes)
    rep_dict = classification_report(y_true, y_pred, labels=active_classes, zero_division=0, output_dict=True)
    rep_text = classification_report(y_true, y_pred, labels=active_classes, zero_division=0)
    per_class = {
        c: {
            "precision": round(float(rep_dict[c]["precision"]), 4),
            "recall": round(float(rep_dict[c]["recall"]), 4),
            "f1": round(float(rep_dict[c]["f1-score"]), 4),
            "support": int(rep_dict[c]["support"]),
        }
        for c in active_classes
    }
    macro_f1 = float(rep_dict.get("macro avg", {}).get("f1-score", 0.0))
    return {
        "df": df,
        "counts": counts,
        "sessions_per_class": sessions_per_class,
        "active_classes": active_classes,
        "X": X,
        "y": y,
        "method": method,
        "accuracy": acc,
        "macro_f1": macro_f1,
        "confusion_matrix": cm,
        "per_class": per_class,
        "report_text": rep_text,
        "n_rows": int(len(df)),
        "n_sessions": int(df["session_id"].nunique()),
    }


def _load_valid_dataset():
    if not DATA.exists():
        raise TrainingError("No training dataset. Calibrate and collect labelled windows first.")
    df = pd.read_csv(DATA)
    missing_cols = [c for c in FEATURE_NAMES + ["label", "session_id"] if c not in df.columns]
    if missing_cols:
        raise TrainingError(f"Dataset schema is outdated (missing {missing_cols[:3]}...). Re-collect data.")
    if "window_ts" not in df.columns:
        df["window_ts"] = np.arange(len(df))
    return df.reset_index(drop=True)


def compute_diagnostics(bundle: dict | None = None) -> dict:
    """Return structured confusion matrix & top feature importances without writing files."""
    if isinstance(bundle, dict) and bundle.get("confusion_matrix") and bundle.get("top_features"):
        return {
            "available": True,
            "trained_at": bundle.get("trained_at"),
            "accuracy": bundle.get("accuracy"),
            "macro_f1": bundle.get("macro_f1"),
            "evaluation": bundle.get("evaluation"),
            "classes": bundle.get("classes", []),
            "confusion_matrix": bundle.get("confusion_matrix", []),
            "per_class": bundle.get("per_class", {}),
            "top_features": bundle.get("top_features", []),
            "n_rows": bundle.get("n_rows"),
            "n_sessions": bundle.get("n_sessions"),
        }

    top_features = []
    trained_model = bundle.get("model") if isinstance(bundle, dict) else None
    if trained_model is not None and hasattr(trained_model, "feature_importances_"):
        imps = sorted(zip(FEATURE_NAMES, trained_model.feature_importances_), key=lambda p: -p[1])[:8]
        top_features = [{"name": n, "importance": round(float(v), 4)} for n, v in imps]

    try:
        df = _load_valid_dataset()
        ev = _evaluate_df(df)
    except TrainingError as exc:
        if top_features:
            return {
                "available": True,
                "trained_at": bundle.get("trained_at") if isinstance(bundle, dict) else None,
                "accuracy": bundle.get("accuracy") if isinstance(bundle, dict) else None,
                "macro_f1": None,
                "evaluation": bundle.get("evaluation") if isinstance(bundle, dict) else None,
                "classes": [],
                "confusion_matrix": [],
                "per_class": {},
                "top_features": top_features,
                "n_rows": None,
                "n_sessions": None,
                "note": str(exc),
            }
        return {"available": False, "error": str(exc)}

    return {
        "available": True,
        "trained_at": bundle.get("trained_at") if isinstance(bundle, dict) else None,
        "accuracy": round(ev["accuracy"], 4),
        "macro_f1": round(ev["macro_f1"], 4),
        "evaluation": ev["method"],
        "classes": ev["active_classes"],
        "confusion_matrix": ev["confusion_matrix"].tolist(),
        "per_class": ev["per_class"],
        "top_features": top_features,
        "n_rows": ev["n_rows"],
        "n_sessions": ev["n_sessions"],
    }


def train():
    """Train and save the model. Returns a text report. Raises TrainingError."""
    df = _load_valid_dataset()
    ev = _evaluate_df(df)
    counts = ev["counts"]
    sessions_per_class = ev["sessions_per_class"]
    active_classes = ev["active_classes"]
    X, y = ev["X"], ev["y"]
    method = ev["method"]
    acc = ev["accuracy"]
    cm = ev["confusion_matrix"]

    lines = [f"Rows: {len(df)}", "Windows per class:", counts.to_string(),
             "", "Sessions per class:", sessions_per_class.to_string(), ""]
    lines += [f"Evaluation: {method}", f"Accuracy: {acc:.4f} (Macro F1: {ev['macro_f1']:.4f})", "",
              ev["report_text"],
              "Confusion matrix (rows=true, cols=pred) " + str(active_classes),
              str(cm)]

    final = _new_model().fit(X, y)
    importances = sorted(zip(FEATURE_NAMES, final.feature_importances_), key=lambda p: -p[1])[:8]
    top_features = [{"name": n, "importance": round(float(v), 4)} for n, v in importances]
    lines += ["", "Top features:"] + [f"  {n}: {v:.3f}" for n, v in importances]

    MODEL_DIR.mkdir(exist_ok=True)
    joblib.dump({
        "model": final,
        "feature_names": FEATURE_NAMES,
        "feature_version": FEATURE_VERSION,
        "trained_at": datetime.now().isoformat(timespec="seconds"),
        "accuracy": float(acc),
        "macro_f1": float(ev["macro_f1"]),
        "evaluation": method,
        "classes": list(active_classes),
        "confusion_matrix": cm.tolist(),
        "per_class": ev["per_class"],
        "top_features": top_features,
        "n_rows": ev["n_rows"],
        "n_sessions": ev["n_sessions"],
    }, MODEL_PATH)
    lines.append(f"\nSaved model: {MODEL_PATH}")
    return "\n".join(lines)


if __name__ == "__main__":
    try:
        print(train())
    except TrainingError as exc:
        raise SystemExit(str(exc))
