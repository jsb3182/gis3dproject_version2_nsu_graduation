"""공개용 추론 계수만 쓴다. 예측값과 기준 정답은 프로세스 밖에 저장하지 않는다."""
import argparse
import json
import os
from pathlib import Path
import subprocess

for name in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "BLIS_NUM_THREADS"):
    os.environ[name] = "1"
import numpy as np

BASE = Path(__file__).resolve().parent
OUTPUT = BASE / "../../src/atlas/cityAIWeights.js"
WIDTH = 4


def sigmoid(logits):
    return 1 / (1 + np.exp(-np.clip(logits, -50, 50)))


def logistic(x, y):
    # 마지막 열은 절편이다. 손실합에 L2 규제를 더한다.
    w = np.zeros(x.shape[1])
    penalty = np.eye(len(w))
    penalty[-1, -1] = 0
    for _ in range(40):
        p = sigmoid(x @ w)
        hessian = x.T @ ((p * (1-p))[:, None] * x) + penalty
        step = np.linalg.solve(hessian, x.T @ (p-y) + penalty @ w)
        w -= step
        if np.max(np.abs(step)) < 1e-10:
            break
    return w


def pack(rows):
    # 간선별 도착 인덱스. 두 번째 홉은 직전 노드로 돌아가는 간선을 뺀다.
    root, branch, z1, z2 = [], [], [], []
    for i, edges in enumerate(rows):
        for edge in edges:
            branch.extend([len(root)] * len(edge["children"]))
            z1.extend(edge["children"])
            z2.append(edge["z"])
            root.append(i)
    return (np.asarray(root, dtype=int), np.asarray(branch, dtype=int),
            np.asarray(z1).reshape(-1, 5), np.asarray(z2).reshape(-1, 5))


def aggregate(h, owner, size):
    out = np.zeros((size, h.shape[1]))
    np.add.at(out, owner, h)
    count = np.maximum(1, np.bincount(owner, minlength=size))[:, None]
    return out / count, count


def initial(beta):
    rng = np.random.default_rng(42)
    return dict(w1=rng.normal(0, .35, (5, WIDTH)), b1=np.zeros(WIDTH),
                w2=rng.normal(0, .35, (5, WIDTH)), u=rng.normal(0, .35, (WIDTH, WIDTH)),
                b2=np.zeros(WIDTH), v=rng.normal(0, .2, WIDTH), beta=beta.copy())


def network(p, x, edges, y=None):
    root, branch, z1, z2 = edges
    h1 = np.tanh(z1 @ p["w1"] + p["b1"])
    first, deg1 = aggregate(h1, branch, len(z2))
    h2 = np.tanh(z2 @ p["w2"] + first @ p["u"] + p["b2"])
    second, deg2 = aggregate(h2, root, len(x))
    logits = x @ p["beta"] + second @ p["v"]
    if y is None:
        return logits
    err = sigmoid(logits) - y
    d2 = ((err[:, None] * p["v"]) / deg2)[root] * (1 - h2**2)
    d1 = ((d2 @ p["u"].T) / deg1)[branch] * (1 - h1**2)
    grad = dict(w1=z1.T @ d1, b1=d1.sum(0), w2=z2.T @ d2, u=first.T @ d2,
                b2=d2.sum(0), v=second.T @ err, beta=x.T @ err)
    loss = (np.logaddexp(0, logits) - y * logits).sum()
    for k in ("w1", "w2", "u", "v", "beta"):
        coeff = p[k].copy()
        if k == "beta":
            coeff[-1] = 0
        loss += .5 * (coeff**2).sum()
        grad[k] += coeff
    return loss, grad


def fit_gnn(beta, x, edges, y):
    # 모든 권역에 같은 초기화 규칙과 고정 예산을 사용한다. 검증값으로 중단하지 않는다.
    p = initial(beta)
    m = {k: np.zeros_like(t) for k, t in p.items()}
    v = {k: np.zeros_like(t) for k, t in p.items()}
    for step in range(1, 121):
        _, grad = network(p, x, edges, y)
        for k, g in grad.items():
            m[k] = .9*m[k] + .1*g
            v[k] = .999*v[k] + .001*g*g
            p[k] -= .025 * (m[k]/(1-.9**step)) / (np.sqrt(v[k]/(1-.999**step)) + 1e-8)
    return p


def split_folds(groups, grids, core):
    for group in np.unique(groups):
        held = groups == group
        # 밖의 조각만 검증 대상인 격자도 제외하기 위해 거리 필터 이전에 겹침을 검사한다.
        train = core & ~held & ~np.isin(grids, grids[held])
        assert not np.intersect1d(grids[train], grids[held]).size
        yield str(group), train, held


def cutoff(distance, y):
    values = np.unique(distance)
    pred = distance[:, None] <= values
    f1 = 2*(y @ pred) / (pred.sum(0) + y.sum())
    return values[np.argmax(f1)]


def metrics(pred, y):
    tp = int((pred & y).sum())
    fp = int((pred & ~y).sum())
    fn = int((~pred & y).sum())
    return dict(tp=tp, fp=fp, fn=fn, f1=2*tp / (2*tp+fp+fn))


def train(sample):
    rows = sample["rows"]
    x = np.asarray([r["x"] for r in rows], dtype=float)
    y = np.asarray([r["y"] for r in rows], dtype=int)
    groups = np.asarray([r["group"] for r in rows])
    grids = np.asarray([r["grid"] for r in rows])
    core = x[:, 0] <= sample["radius"]
    assert (len(rows), len(np.unique(groups)), len(np.unique(grids))) == (2488, 14, 1792)
    assert (core.sum(), y.sum()) == (433, 213)
    pred = {k: np.zeros(len(rows), dtype=bool) for k in ("gnn", "logistic", "distance")}
    seen = np.zeros(len(rows), dtype=int)
    weights = {}
    for group, fit, held in split_folds(groups, grids, core):
        test = held & core
        seen[held] += 1
        assert len(np.unique(y[fit])) == 2
        mu, std = x[fit].mean(0), x[fit].std(0)
        std[std == 0] = 1
        features = np.column_stack(((x - mu) / std, np.ones(len(x))))
        edges = pack(rows[i]["edges"] for i in np.flatnonzero(fit))
        beta = logistic(features[fit], y[fit])
        model = fit_gnn(beta, features[fit], edges, y[fit])
        # 실제 배포할 정밀도로 반올림한 계수를 검증한다.
        p = {k: np.round(v, 9) for k, v in dict(mu=mu, std=std, lr=beta, **model).items()}
        weights[group] = {k: v.tolist() for k, v in p.items()}
        validation = np.column_stack(((x[test] - p["mu"]) / p["std"], np.ones(test.sum())))
        neighbors = pack(rows[i]["edges"] for i in np.flatnonzero(test))
        pred["gnn"][test] = network(p, validation, neighbors) >= 0
        pred["logistic"][test] = validation @ p["lr"] >= 0
        pred["distance"][test] = x[test, 0] <= cutoff(x[fit, 0], y[fit])
    assert np.all(seen == 1)
    scores = {k: metrics(v, y.astype(bool)) for k, v in pred.items()}
    print(json.dumps(scores, indent=2))
    return weights, {k: v["f1"] for k, v in scores.items()}


def render(weights, validation):
    def compact(obj):
        return json.dumps(obj, allow_nan=False, separators=(",", ":"))

    lines = ["// scripts/ai/train.py로 생성. v5의 권역별 교차검증 계수만 포함한다.",
             "export const aiValidation=" + compact(validation), "export const weights={"]
    lines.extend(f'  "{group}":{compact(model)},' for group, model in weights.items())
    return "\n".join(lines + ["}", ""])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="파일을 쓰지 않고 기존 계수와 대조")
    args = parser.parse_args()
    data = json.loads(subprocess.check_output(["node", str(BASE / "sample.mjs")]))
    output = render(*train(data))
    if args.check:
        if output != OUTPUT.read_text(encoding="utf-8"):
            raise SystemExit("저장된 추론 계수와 학습 결과가 다릅니다.")
    else:
        OUTPUT.write_text(output, encoding="utf-8")
