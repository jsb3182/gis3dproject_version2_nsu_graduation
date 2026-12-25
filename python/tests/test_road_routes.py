import unittest

from shapely.geometry import LineString

from webgis.routes import shortest, split_graph, trace


class RoadTests(unittest.TestCase):
    def test_two_points_on_bent_link(self):
        src, dst = (20, 5), (103, 80)
        graph, snapped = split_graph({('x', 'y'): LineString([(0, 0), (100, 0), (100, 100)])}, [src, dst])
        hops = shortest(graph, snapped[dst])
        meters, path = trace(hops, snapped[src], src, dst)
        self.assertEqual(meters, 168)
        self.assertEqual(path, [(20, 0), (100, 0), (100, 80)])
        reverse = trace(shortest(graph, snapped[src]), snapped[dst], dst, src)
        self.assertEqual(reverse, (meters, path[::-1]))

    def test_bridge_crossing_disconnected_and_too_far(self):
        graph, snapped = split_graph({
            ('a', 'b'): LineString([(0, 0), (100, 100)]),
            ('c', 'd'): LineString([(0, 100), (100, 0)]),
            ('b', 'e'): LineString([(100, 100), (2000, 100)])
        }, [(0, 0), (100, 0), (0, -251)])
        self.assertNotIn((0, -251), snapped)
        hops = shortest(graph, 'a')
        self.assertIn('b', hops)
        self.assertNotIn('c', hops)
        self.assertNotIn('d', hops)
        self.assertNotIn('e', hops)

    def test_no_bridge_over_node_gap(self):
        graph, _ = split_graph({
            ('a', 'b'): LineString([(0, 0), (100, 0)]),
            ('b', 'c'): LineString([(150, 0), (200, 0)])
        }, [])
        self.assertIsNone(trace(shortest(graph, 'c'), 'a', (0, 0), (200, 0)))
