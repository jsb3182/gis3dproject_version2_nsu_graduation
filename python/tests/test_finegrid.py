import unittest

from webgis.finegrid import crosswalk, parent_code


class VerifiedSubcells(unittest.TestCase):
    def setUp(self):
        self.parents = {(956000, 1851500): "다바56a51b"}
        self.cells = []
        for col in range(5):
            for row in range(5):
                x, y = 956000 + 100*col, 1851500 + 100*row
                self.cells.append((f"다바56{col}51{row+5}", (x, y, x+100, y+100)))

    def test_all_children_and_other_districts(self):
        found = crosswalk(self.parents, [("바깥", (0, 0, 100, 100)), *reversed(self.cells)])
        self.assertEqual(found["다바56a51b"], sorted(c for c, _ in self.cells))
        self.assertEqual(parent_code("다바569510"), "다바56b51a")

    def test_no_missing_duplicate_or_displaced_cell(self):
        a, b = self.cells[:2]
        for cells in (self.cells[1:], self.cells+[a], [(a[0], b[1]), (b[0], a[1])]+self.cells[2:],
                      [("다바570515", a[1])]+self.cells[1:], [("다바56051x", a[1])]+self.cells[1:],
                      [(a[0], (956000, 1851500, 956099, 1851600))]+self.cells[1:]):
            with self.assertRaises(ValueError):
                crosswalk(self.parents, cells)
