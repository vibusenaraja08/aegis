import json
from pathlib import Path
from sensors.health import ModalityHealthState
from sensors.simulator import SensorReading, SensorType
from reasoning.fusion import ModalityEvidence, AvailabilityAwareMultimodalFusion, aggregate_environmental_evidence
from decision.priority import VictimPriorityEngine, PriorityBand, VictimPriorityResult
from decision.routing import RouteConfig, RouteEdge, WaypointNode, TacticalMapGraph, TacticalRouteEngine, RouteSafetyStatus
from scenarios import NormalFireScenario, EscalationScenario, NetworkFailureScenario, ModalityFailureScenario, ModalityFailureMode


def fusion_contracts():
    fusion = AvailabilityAwareMultimodalFusion()
    base_modalities = {
        "vision": ModalityEvidence("vision", 0.8, ModalityHealthState.AVAILABLE, 1.0),
        "audio": ModalityEvidence("audio", 0.6, ModalityHealthState.AVAILABLE, 1.0),
        "environment": ModalityEvidence("environment", 0.7, ModalityHealthState.AVAILABLE, 1.0),
        "temporal": ModalityEvidence("temporal", 0.5, ModalityHealthState.AVAILABLE, 1.0),
    }
    base = fusion.fuse("Zone-A", base_modalities, timestamp=100.0)
    audio_off = fusion.fuse("Zone-A", {**base_modalities, "audio": ModalityEvidence("audio", None, ModalityHealthState.OFFLINE, 0.0)}, timestamp=100.0)
    unknown = fusion.fuse("Zone-Lost", {key: ModalityEvidence(key, None, ModalityHealthState.OFFLINE, 0.0) for key in ("vision", "audio", "environment", "temporal")}, timestamp=100.0)
    gap = fusion.fuse("Blind-Zone", {
        "vision": ModalityEvidence("vision", None, ModalityHealthState.NOT_CONFIGURED, 0.0, is_coverage_gap=True),
        "environment": ModalityEvidence("environment", 0.6, ModalityHealthState.AVAILABLE, 1.0),
    }, timestamp=100.0)
    return {
        "baseline": {"fusedEvidence": base.fused_evidence, "confidence": base.confidence, "dataStatus": base.data_status.value},
        "audioOffline": {"fusedEvidence": audio_off.fused_evidence, "confidence": audio_off.confidence, "dataStatus": audio_off.data_status.value},
        "completeOutage": {"fusedEvidence": unknown.fused_evidence, "confidence": unknown.confidence, "dataStatus": unknown.data_status.value, "unknown": unknown.is_unknown},
        "coverageGap": {"fusedEvidence": gap.fused_evidence, "coverageGap": gap.visual_coverage_gap, "dataStatus": gap.data_status.value},
    }


def priority_contracts():
    engine = VictimPriorityEngine()
    baseline = engine.evaluate_person("P-001", 0.8, 0.7, 0.6, 0.5, 0.9, location="Zone-A", timestamp=100.0)
    missing = engine.evaluate_person("P-002", 0.8, 0.7, None, 0.5, 0.9, location="Zone-A", timestamp=100.0)
    ranked = engine.rank_victims([
        VictimPriorityResult("P-004", priority_score=30.0, priority_band=PriorityBand.P3_DELAYED),
        VictimPriorityResult("P-001", priority_score=60.0, priority_band=PriorityBand.P2_URGENT),
        VictimPriorityResult("P-003", priority_score=85.0, priority_band=PriorityBand.P1_CRITICAL),
        VictimPriorityResult("P-002", priority_score=60.0, priority_band=PriorityBand.P2_URGENT),
        VictimPriorityResult("P-005", priority_score=None, priority_band=PriorityBand.UNKNOWN),
    ])
    return {
        "baseline": {"score": baseline.priority_score, "band": baseline.priority_band.value},
        "missingDistress": {"score": missing.priority_score, "band": missing.priority_band.value, "distressAvailable": missing.component_availability["distress_evidence"]},
        "ranking": [victim.victim_id for victim in ranked.ranked_victims],
    }


def route_contracts():
    engine = TacticalRouteEngine(RouteConfig(max_route_distance=500.0))
    def graph(nodes, edges):
        g = TacticalMapGraph()
        for node in nodes: g.add_waypoint(node)
        for edge in edges: g.add_edge(edge)
        return g
    safe = engine.find_route(graph([
        WaypointNode("A", "Zone-A", hazard_risk=10.0, uncertainty=0.05), WaypointNode("B", "Zone-B", hazard_risk=15.0, uncertainty=0.05), WaypointNode("C", "Zone-C", hazard_risk=10.0, uncertainty=0.05)], [RouteEdge("A", "B", 50.0), RouteEdge("B", "C", 50.0)]), "A", "C")
    bypass = engine.find_route(graph([
        WaypointNode("A", "Zone-A", hazard_risk=10.0), WaypointNode("B", "Zone-B", hazard_risk=80.0), WaypointNode("C", "Zone-C", hazard_risk=20.0), WaypointNode("D", "Zone-D", hazard_risk=30.0), WaypointNode("F", "Zone-F", hazard_risk=10.0)], [RouteEdge("A", "B", 20.0), RouteEdge("B", "F", 20.0), RouteEdge("A", "C", 30.0), RouteEdge("C", "D", 30.0), RouteEdge("D", "F", 30.0)]), "A", "F")
    partial = engine.find_route(graph([
        WaypointNode("A", "Zone-A", hazard_risk=10.0), WaypointNode("B", "Zone-B", hazard_risk=20.0, is_coverage_gap=True, uncertainty=0.45), WaypointNode("C", "Zone-C", hazard_risk=10.0)], [RouteEdge("A", "B", 40.0), RouteEdge("B", "C", 40.0)]), "A", "C")
    return {
        "safe": {"waypoints": safe.waypoints, "status": safe.safety_status.value},
        "criticalBypass": {"waypoints": bypass.waypoints, "status": bypass.safety_status.value, "maxHazard": bypass.max_hazard_risk},
        "coverageGap": {"waypoints": partial.waypoints, "status": partial.safety_status.value},
    }


def scenario_contracts():
    normal = NormalFireScenario(zone_id="Sector-A").run(step_count=4)
    escalation = EscalationScenario(zone_id="Sector-Flashover").run(step_count=5)
    network = NetworkFailureScenario(zone_id="Sector-Isolated").run(step_count=3)
    outage = ModalityFailureScenario(zone_id="Sector-Degraded").run_case(ModalityFailureMode.COMPLETE_OUTAGE)
    return {
        "normalFire": {"riskScore": normal.risk_result.score, "riskBand": normal.risk_result.band.value, "routePassable": normal.route_result.is_passable},
        "escalation": {"stepCount": escalation.step_count, "firstRisk": escalation.details["step_history"][0]["risk_score"], "lastRisk": escalation.details["step_history"][-1]["risk_score"], "lastBand": escalation.details["step_history"][-1]["risk_band"], "route": escalation.route_result.waypoints},
        "networkFailure": {"network": network.network_status.value, "riskAvailable": network.risk_result.score is not None, "operational": network.overall_status},
        "completeOutage": {"riskScore": outage.risk_result.score, "riskBand": outage.risk_result.band.value, "routeStatus": outage.route_result.safety_status.value},
    }


if __name__ == "__main__":
    output = {"source": "reference/python_aegis", "fusion": fusion_contracts(), "priority": priority_contracts(), "routing": route_contracts(), "scenarios": scenario_contracts()}
    Path(__file__).with_name("python_reference_outputs.json").write_text(json.dumps(output, indent=2, sort_keys=True) + "\n")
    print(json.dumps(output, indent=2, sort_keys=True))
