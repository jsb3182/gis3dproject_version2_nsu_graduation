"""합성 표본으로 격자 누수와 이웃 메시지의 역전파를 검증한다."""
import unittest
from train import initial, network, pack, split_folds, np


class TestTraining(unittest.TestCase):
    def test_grid_crossing_boundary(self):
        groups = np.array(["A", "A", "B", "B", "B", "C"])
        grids = np.array([0, 1, 0, 1, 2, 3])
        # A의 거리 상한 밖인 1번 격자도 B의 학습 자료에 들어갈 수 없다.
        core = np.array([True, False, True, True, True, True])
        folds = list(split_folds(groups, grids, core))
        self.assertEqual(len(folds), 3)
        self.assertEqual(np.flatnonzero(folds[0][1]).tolist(), [4, 5])
        self.assertEqual(np.flatnonzero(folds[1][1]).tolist(), [5])
        np.testing.assert_array_equal(sum(f[2] for f in folds), np.ones(6))

    def test_backprop(self):
        # 가지가 두 개인 출발점, 잎 노드, 고립 노드 모두를 포함한다.
        rng = np.random.default_rng(9)
        x = np.column_stack((rng.normal(size=(3, 6)), np.ones(3)))
        y = np.array([0, 1, 0])
        z = rng.normal(size=(6, 5))
        edges = pack([[dict(z=z[0], children=[z[1], z[2]]), dict(z=z[3], children=[])],
                      [dict(z=z[4], children=[z[5]])], []])
        p = initial(np.zeros(7))
        _, grad = network(p, x, edges, y)
        for k, values in p.items():
            for j in np.ndindex(values.shape):
                old, eps = values[j], 1e-5
                values[j] = old + eps
                plus, _ = network(p, x, edges, y)
                values[j] = old - eps
                minus, _ = network(p, x, edges, y)
                values[j] = old
                self.assertAlmostEqual(grad[k][j], (plus-minus)/(2*eps), places=7)


if __name__ == "__main__":
    unittest.main()
