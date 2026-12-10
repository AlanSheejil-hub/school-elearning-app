from dataclasses import dataclass
from typing import Literal
import re

from .library import Source


EvolutionVisual = Literal["moths_lichen", "moths_soot", "moth_population", "finch_ancestor", "finch_branches"]
EvolutionTopic = Literal["overview", "moths", "finches"]

SEARCH_TERMS: dict[EvolutionTopic, str] = {
    "overview": "evolution evidence natural selection peppered moths lichen soot industrialisation colour proportions and adaptive radiation Galapagos Darwin finches seed eating insectivorous vegetarian beaks",
    "moths": "natural selection peppered moths white winged dark melanised industrialisation lichen soot moth camouflage proportions predators",
    "finches": "adaptive radiation Galapagos Darwin finches varieties originally seed eating altered beaks insectivorous vegetarian finches",
}


@dataclass(frozen=True)
class EvolutionStage:
    visual: EvolutionVisual
    label: str
    narration: str
    evidence: tuple[str, ...]


MOTHS = (
    EvolutionStage(
        "moths_lichen", "Moths on pale bark",
        "Light moths blended into lichen-covered trees before industrialisation. Dark moths stood out against the pale bark, so predators could spot them more easily.",
        ("lichen", "dark-coloured moth", "predators"),
    ),
    EvolutionStage(
        "moths_soot", "Moths on dark bark",
        "Industrial soot darkened the tree trunks. Dark moths now blended into the bark more closely, while light moths were easier for predators to see.",
        ("tree trunks became dark", "white-winged moth", "predators"),
    ),
    EvolutionStage(
        "moth_population", "The population changes",
        "Light moths were more common in the earlier collection. After industrialisation, dark moths were more common. The proportions in the population changed across generations.",
        ("collection of moths", "proportion was reversed"),
    ),
)

FINCHES = (
    EvolutionStage(
        "finch_ancestor", "A seed-eating ancestor",
        "The finch example starts with a seed-eating ancestral form. The chapter describes how later finches developed different beak shapes.",
        ("seed-eating features", "altered beaks"),
    ),
    EvolutionStage(
        "finch_branches", "Beaks branch into different forms",
        "Over generations, different beak shapes helped finches use different foods, including insects and plant foods. The chapter calls this diversification from a common ancestral form adaptive radiation.",
        ("altered beaks", "insectivorous and vegetarian finches", "adaptive radiation"),
    ),
)

TITLES = {
    "overview": "Evolution in Moths and Finches",
    "moths": "Natural Selection in Peppered Moths",
    "finches": "Darwin’s Finches and Adaptive Radiation",
}
TOPIC_STAGES = {
    "overview": (*MOTHS[:2], *FINCHES),
    "moths": MOTHS,
    "finches": FINCHES,
}


def searchable(text: str) -> str:
    return " ".join(re.findall(r"\w+", text.casefold()))


def select_topic(topic: str) -> EvolutionTopic | None:
    question = searchable(topic)
    if re.fullmatch(r"(?:the )?(?:(?:chapter (?:on )?)?evolution(?: chapter)?|biological evolution|how evolution works|how does evolution work)", question):
        return "overview"
    if re.fullmatch(r"(?:natural selection|industrial melanism|(?:how )?(?:the )?peppered moths?(?: evolved| adapted)?)", question):
        return "moths"
    if re.search(r"\b(?:peppered moths?|industrial melanism)\b", question) or (
        re.search(r"\bmoths?\b", question) and re.search(r"\b(?:camouflag\w*|adapt\w*|evolv\w*)\b", question)
    ):
        return "moths"
    if re.fullmatch(r"(?:the )?adaptive radiation", question) or re.search(
        r"\b(?:darwin s finches|galapagos finches|finch(?:es)? beaks|beaks? of (?:the )?finches)\b", question,
    ):
        return "finches"
    return None


def plan(topic: EvolutionTopic, sources: list[Source]) -> list[tuple[EvolutionStage, Source]]:
    passages = [(source, f" {searchable(source.text)} ") for source in sources]
    stages = []
    for stage in TOPIC_STAGES[topic]:
        anchors = [f" {searchable(phrase)} " for phrase in stage.evidence]
        supporting = next((source for source, passage in passages if all(anchor in passage for anchor in anchors)), None)
        if supporting is None:
            return []
        stages.append((stage, supporting))
    return stages
