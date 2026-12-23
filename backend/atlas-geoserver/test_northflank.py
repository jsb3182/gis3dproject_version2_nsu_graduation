"""공개 저장소에서 전용 서비스 한 개만 생성하는 Northflank 요청 사양을 확인한다."""
import json
from pathlib import Path
import unittest

HERE = Path(__file__).resolve().parent


class CombinedServiceTest(unittest.TestCase):
    def setUp(self):
        self.service = json.loads((HERE / "northflank.json").read_text(encoding="utf-8"))

    def test_service_and_resources(self):
        self.assertEqual(set(self.service), {
            "name", "billing", "deployment", "vcsData", "buildSettings", "ports", "healthChecks"
        })
        self.assertEqual(self.service["name"], "atlas-geoserver")
        self.assertEqual(self.service["billing"], {"deploymentPlan": "nf-compute-20"})
        self.assertEqual(self.service["deployment"], {"instances": 1, "docker": {"configType": "default"}})
        self.assertEqual(self.service["vcsData"], {
            "projectUrl": "https://github.com/jsb3182/gis3dproject_version2_nsu_graduation",
            "projectType": "github", "projectBranch": "codex/atlas-release"
        })
        docker = self.service["buildSettings"]["dockerfile"]
        self.assertEqual(docker["dockerWorkDir"], "/")
        self.assertEqual(HERE.parents[1] / docker["dockerFilePath"].lstrip("/"), HERE / "Dockerfile")
        self.assertTrue((HERE / "Dockerfile").is_file())

    def test_one_public_port(self):
        self.assertEqual(self.service["ports"], [
            {"name": "wms", "internalPort": 8080, "public": True, "protocol": "HTTP"}
        ])
        health, = self.service["healthChecks"]
        self.assertEqual((health["type"], health["protocol"], health["port"], health["path"]),
                         ("readinessProbe", "HTTP", 8080, "/healthz"))
        self.assertLess(health["timeoutSeconds"], health["periodSeconds"])
        self.assertIn("127.0.0.1:8080/healthz", (HERE / "Dockerfile").read_text("utf-8"))
