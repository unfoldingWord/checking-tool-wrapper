/* eslint-env jest */
import React, {
  useEffect,
  useRef,
  useState,
} from 'react';
import PropTypes from 'prop-types';
import { createTcuiTheme, TcuiThemeProvider } from 'tc-ui-toolkit';
import { connect } from 'react-redux';
import isEqual from 'deep-equal';
import path from 'path-extra';
// helpers
import * as settingsHelper from './helpers/settingsHelper';
import { getThelpsManifestRelation } from './helpers/resourcesHelpers';
// components
import GroupMenuContainer from './containers/GroupMenuContainer';
import VerseCheckWrapper from './components/VerseCheckWrapper';
import TranslationHelpsWrapper from './components/TranslationHelpsWrapper';
import CheckInfoCardWrapper from './components/CheckInfoCardWrapper';
import ScripturePaneWrapper from './components/ScripturePaneWrapper';
// selectors
import {
  getBibles,
  getContextId,
  getCurrentPaneSettings,
  getCurrentToolName,
  getGatewayLanguageBibles,
  getGatewayLanguageCode,
  getProjectManifest,
  getTargetBible,
  getTcState,
  getToolApi,
  getTranslateState,
} from './selectors';
import * as gatewayLanguageHelpers from './helpers/gatewayLanguageHelpers';
import {
  ALGORITHM_CERTAIN_CONFIDENCE,
  cleanGlQuote,
  cleanQuote,
  compareUnicodeStrings,
  fetchPreviousSelectionData,
  getAlgorithmCertainConfidenceSetting,
  getLocalAiServerStatus,
  normalizeForCompare,
  queryAiAPI,
  queryAiAPIModels,
  readSettingsForChecking_,
  redactOptions,
  saveSettingsForChecking_,
  updatedPreviousSelectionsData,
  usesAiServer,
} from './utils/checkingSuggestionsUtils';
import { LlmRequestQueue } from './utils/LlmRequestQueue';
import {
  fetchAlignmentHistoryEntries,
  getAlignedTargetWords,
  getSuggestionHistory,
  getSuggestionOlHistory,
  getVerseAlignments,
  updateAlignmentEntrySelection,
} from './utils/alignmentHistoryUtils';
import {
  addQuoteAlignmentHistory,
  fetchAlignmentQuoteIndex,
  getQuoteAlignmentHistory,
} from './utils/alignmentQuoteHistoryUtils';
import { TRANSLATION_NOTES, TRANSLATION_WORDS } from './common/constants';
import {
  countEdgeWords,
  getEdgeWordsForVerse,
  readProjectSelectionEntries,
} from './utils/edgeWordUtils';
import {
  countOlSelections,
  getCheckOlCount,
  getCheckOlKeys,
  getCheckOlPlace,
  getCheckOlWordsWithGlosses,
  getOlHistoryForCheck,
  loadOlBookForSuggestions,
  newOlSelections,
} from './utils/originalLanguageUtils';
import delay from './utils/delay';
import { getVerseText } from './helpers/verseHelpers';
import { getQuoteAsString } from './helpers/checkAreaHelpers';

const theme = createTcuiTheme({
  typography: { useNextVariants: true },
  scrollbarThumb: { borderRadius: '10px' },
});

const styles = {
  containerDiv:{
    display: 'flex',
    flexDirection: 'row',
    width: '100vw',
  },
  centerDiv: {
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
    overflowX: 'auto',
  },
  scripturePaneDiv: {
    display: 'flex',
    flexShrink: '0',
    height: '250px',
    paddingBottom: '20px',
  },
};

const selectionsData = {
  groupId: null,
  selections: {},
  // alignment history of the group `alignmentGroupId` (plans/alignment-history.md), or null when
  // the `llmUseAlignmentHistory` setting is off
  alignmentEntries: null,
  alignmentGroupId: null,
  // translationNotes: every aligned verse of the projects, indexed by original-language lemmas
  // (`fetchAlignmentQuoteIndex`; plans/translation-notes-suggestions.md, Step 3), or null when the
  // `llmUseAlignmentHistory` setting is off; read once per tool session, since it reads every
  // alignment chapter of the projects
  quoteIndex: null,
  // the group's history keyed by the original-language quote, `{ lemma: {}, form: {} }`
  // (plans/original-language-history.md, Step 3); not saved, and sent to the algorithm only as
  // each check's `olHistory`
  olSelections: null,
};

/**
 * Edge-word counts of the current project's saved translationWords selections, every group of the
 * book (`countEdgeWords`; plans/combined-suggestion-quality.md, Step 2); `key` is the project folder and
 * book they were read for. Cleared when a selection is saved.
 */
const edgeWordsCache = { key: null, counts: null };

/** books of the original-language bibles read for the history, by book id */
const olBooksCache = {};

/** English glosses of Strong's numbers, read from the lexicons for the AI prompt (`getOlLexiconGloss`) */
const olGlossCache = {};

const glBiblesCache = {
  glBibleId: null,
  targetLangId: null,
  resourceId: null,
  bibles: {},
};

const __suggestionsCache = {};

/**
 * The project folder name of a project path.
 * @param {string} projectSaveLocation
 * @returns {string}
 */
function getProjectName(projectSaveLocation) {
  return projectSaveLocation ? path.parse(projectSaveLocation).base : '';
}

/** number of suggestion requests bundled into each AI query */
const DEFAULT_SUGGESTION_REQUESTS_PER_CALL = 1;

/**
 * Top-level checking-tool layout: group menu, scripture pane, check info card, verse check,
 * and translation helps, wired together with the auto-suggestion and selection-history helpers.
 * @param {object} props
 * @param {object} props.bibles - target-language bible resources
 * @param {object} props.contextId - current check's context (checkId, groupId, reference)
 * @param {Array} props.currentPaneSettings - scripture pane display settings
 * @param {string} props.gatewayLanguageCode - gateway language code
 * @param {string} props.gatewayLanguageQuote - aligned gateway-language quote for the current check
 * @param {Array} props.glBibles - available gateway-language bibles
 * @param {Function} props.setToolSettings - persists tool settings to the host app
 * @param {object} props.tc - host tCore state (target book, resources, project info)
 * @param {object} props.toolApi - this tool's Api instance
 * @param {string} props.toolName - current tool name
 * @param {Function} props.translate - localization function
 * @param {Array} props.tsvRelation - tHelps manifest relation data
 * @returns {JSX.Element}
 */
function Container({
  bibles,
  contextId,
  currentPaneSettings,
  gatewayLanguageCode,
  gatewayLanguageQuote,
  glBibles,
  manifest,
  setToolSettings,
  targetBible,
  tc,
  toolApi,
  toolName,
  translate,
  tsvRelation,
}) {
  const [showHelps, setShowHelps] = useState(true);
  const [editVerseInScrPane, setEditVerseInScrPane] = useState(null); // trigger to edit first verse in Expanded Scripture Pane
  const settingsForSuggestionsRef = useRef(null);
  const [triggerGenerateSuggestionsStart, setTriggerGenerateSuggestionsStart] = useState(false);
  const generateSuggestionsRestartRef = useRef(false);
  const generateSuggestionsRunningRef = useRef(false);
  const suggestionsRequestQueueRef = useRef(new LlmRequestQueue(__suggestionsCache));
  const {
    checkId, groupId, reference,
  } = contextId || {};
  const { chapter, verse } = reference || {};

  /**
   * Whether AI suggestions are in use: suggestions and AI suggestions turned on, with a server URL or
   * the local AI server.
   * Only AI suggestions are cached, so only then are suggestions made ahead of time.
   * @returns {boolean} - true when AI suggestions are in use
   */
  function isAiSuggestionsOn() {
    const settings = settingsForSuggestionsRef.current;
    return !!(settings?.suggestionsEnabled && settings.llmSuggestionsEnabled && usesAiServer(settings));
  }

  /**
   * Generates auto-select suggestions for all groups in the checking tool. Manages a suggestion
   * generation process that can be paused, restarted, and prioritized. When invoked while already
   * running, it shuts down the current process and restarts.
   *
   * The function processes groups sequentially, creating suggestion requests for checks that lack
   * selections. It respects priority flags and scope options to control which groups are processed.
   *
   * @param {boolean} [priority=false] - whether to prioritize these requests in the suggestion queue
   * @param {boolean} [force=false] - whether to force regeneration of suggestions even if they exist in cache
   * @param {boolean} [currentGroupOnly=false] - whether to limit processing to only the current group
   * @param {boolean} [skipCurrentGroup=false] - whether to skip the current group and process only other groups
   * @returns {Promise<void>}
   */
  async function generateSuggestionsForGroups(priority = false, force = false, currentGroupOnly = false, skipCurrentGroup = false) {
    if (!isAiSuggestionsOn()) {
      // algorithm suggestions aren't cached, so there is nothing to make ahead of time; a run
      // already going stops at its next check
      return;
    }

    if (generateSuggestionsRunningRef.current) { // if process already running, shut it down first
      // console.log(`generateSuggestionsForGroups - alreading running, restarting`);
      generateSuggestionsRestartRef.current = true;

      while (generateSuggestionsRunningRef.current) {
        // eslint-disable-next-line no-await-in-loop
        await delay(100); // waiting
      }
    }

    setTriggerGenerateSuggestionsStart(false);
    generateSuggestionsRestartRef.current = false;
    generateSuggestionsRunningRef.current = true;
    const projectSaveLocation = tc?.projectSaveLocation;
    const glOwnerStr = tc.gatewayLanguageOwner;
    const targetLanguageDetails = manifest.target_language;
    const targetLanguageId = targetLanguageDetails?.id;
    await delay(1);

    const groupsData = toolApi._getGroupData();
    // console.log(`generateSuggestionsForGroups - got groupsData`);
    await generateSuggestionsForGroupSub(groupsData, targetLanguageId, force, targetLanguageDetails, projectSaveLocation, glOwnerStr, priority, currentGroupOnly, skipCurrentGroup);
    // eslint-disable-next-line require-atomic-updates
    generateSuggestionsRunningRef.current = false;
  }

  /**
   * Processes groups of checks to generate LLM suggestions for items without selections.
   * Manages scope and ordering of group processing based on match criteria.
   *
   * @param {object} groupsData - all groups data containing checks to process
   * @param {string} targetLanguageId - target language identifier
   * @param {boolean} force - whether to force regeneration of existing suggestions
   * @param {object} targetLanguageDetails - complete target language metadata
   * @param {string} projectSaveLocation - file system path to project save directory
   * @param {string} glOwnerStr - gateway language owner identifier
   * @param {boolean} priority - whether these requests should be prioritized in queue
   * @param {boolean} currentGroupOnly - limits processing to only the current group
   * @param {boolean} skipCurrentGroup - skips the current group and processes others
   * @returns {Promise<void>}
   */
  async function generateSuggestionsForGroupSub(groupsData, targetLanguageId, force, targetLanguageDetails, projectSaveLocation, glOwnerStr, priority, currentGroupOnly, skipCurrentGroup) {
    const defaultsuggestionrequestspercall = settingsForSuggestionsRef.current?.llmGrouping || DEFAULT_SUGGESTION_REQUESTS_PER_CALL;

    /**
     * Generates suggestions for a subset of groups based on match criteria.
     * Iterates through groups and creates suggestion requests for checks lacking selections.
     *
     * @param {string|null} matchGroupId - processes only this specific group when provided
     * @param {string|null} matchAfterGroupId - processes only groups after this group ID
     * @param {string|null} matchBeforeGroupId - processes only groups before this group ID
     * @returns {Promise<void>}
     */
    async function generateSuggestionForSubgroup(matchGroupId = null, matchAfterGroupId = null, matchBeforeGroupId = null) {
      let findGroupId = matchGroupId;
      // let count = 0;

      if (matchAfterGroupId) {
        findGroupId = matchAfterGroupId;
      } else if (matchBeforeGroupId) {
        findGroupId = matchBeforeGroupId;
      }

      if (generateSuggestionsRestartRef.current
        || !isAiSuggestionsOn()) {
        return;
      }

      const groupIds = Object.keys(groupsData) || [];
      let foundMatch = false;
      let pendingRequests = [];
      let pendingForce = false;

      function submitSuggestionRequest(suggestionsRequestQueue, request, force_) {
        suggestionsRequestQueue.makeSuggestionRequest(
          request,
          null, // nobody waits for these, so clearing the queue may drop them
          false,
          force_,
        );
      }

      // bundles requests so that DEFAULT_SUGGESTION_REQUESTS_PER_CALL are sent per AI query
      function flushPendingRequests() {
        if (pendingRequests.length) {
          submitSuggestionRequest(suggestionsRequestQueueRef?.current, pendingRequests, pendingForce);
          pendingRequests = [];
          pendingForce = false;
        }
      }

      for (const groupId of groupIds) {
        if (generateSuggestionsRestartRef.current
          || !isAiSuggestionsOn()) {
          break;
        }

        const matchedGroupId = groupId === findGroupId;

        if (matchedGroupId) {
          foundMatch = true;
        }

        if (matchGroupId) { // in this case we are only processing the same group
          if (!foundMatch) {
            continue;
          } else if (!matchedGroupId) {
            break;
          }
        } else if (matchAfterGroupId) { // in this case we process only groups after this groupId
          if (!foundMatch) {
            continue;
          } else if (matchedGroupId) {
            continue;
          }
        } else if (matchBeforeGroupId) {
          if (foundMatch) {
            break;
          }
        }

        const group = groupsData[groupId];
        // eslint-disable-next-line no-await-in-loop
        await delay(1);
        // console.log(`generateSuggestionsForGroups for group ${groupId}`);

        for (const check of group) {
          if (generateSuggestionsRestartRef.current
            || !isAiSuggestionsOn()) {
            break;
          }

          if (!check?.selections?.length) {
            // count++;
            const suggestionsRequestQueue = suggestionsRequestQueueRef?.current;

            // console.log(`generateSuggestionsForGroups - no selection for check ${check}`);
            const contextId = check?.contextId;
            const reference = contextId?.reference;
            const {
              bookId, chapter, verse,
            } = reference || {};
            const checkId = contextId?.checkId;
            const key = generateKey(targetLanguageId, groupId, bookId, chapter, verse, checkId);

            if (force || !suggestionsRequestQueue.alreadyHaveSuggestionsForKey(key)) {
              const { verseText } = getVerseText(targetBible, contextId, true);
              const gatewayLanguageQuote_ = gatewayLanguageHelpers.getAlignedGLTextHelper(
                contextId,
                glBibles,
                gatewayLanguageCode,
                tsvRelation,
                true
              );

              if (gatewayLanguageQuote_) {
                const llmQueryUrl_ = settingsForSuggestionsRef.current.llmSuggestionsEnabled ? settingsForSuggestionsRef.current.llmQueryUrl : '';
                const llmUseLocalServer_ = !!(settingsForSuggestionsRef.current.llmSuggestionsEnabled &&
                  settingsForSuggestionsRef.current.llmUseLocalServer);
                const data = {
                  algorithmCertainConfidence: getAlgorithmCertainConfidenceSetting(settingsForSuggestionsRef.current),
                  apiToken: settingsForSuggestionsRef.current.llmApiToken,
                  alignedGLText: gatewayLanguageQuote_,
                  contextId,
                  currentModel: settingsForSuggestionsRef.current.currentModel,
                  force,
                  gatewayLanguageCode,
                  key,
                  llmEnableThinking: !!settingsForSuggestionsRef.current.llmEnableThinking,
                  llmExtraParams: settingsForSuggestionsRef.current.llmExtraParams,
                  llmSuggestionsEnabled: settingsForSuggestionsRef.current.llmSuggestionsEnabled,
                  llmTemperature: settingsForSuggestionsRef.current.llmTemperature,
                  llmQueryUrl: llmQueryUrl_,
                  llmUseLocalServer: llmUseLocalServer_,
                  targetLanguageDetails,
                  verseText,
                };

                loadSelectionHistory(projectSaveLocation, contextId, groupId, glOwnerStr, data);
                updateAlignmentHistory(projectSaveLocation, groupId, glOwnerStr);

                // eslint-disable-next-line no-await-in-loop
                await delay(1);

                // saveAlignmentData(projectSaveLocation, __previousSelectionsCache, getSelectionsDataToSave());
                // // eslint-disable-next-line no-await-in-loop
                // await delay(1);

                // console.log(selectionsForWord);

                const request = {
                  ...data,
                  // copy - selectionsData is reused for each check
                  selectionsData: getSelectionsDataForCheck(projectSaveLocation, contextId, gatewayLanguageQuote_),
                  olWords: getOlWordsForCheck(projectSaveLocation, contextId),
                  placement: getPlacementForCheck(projectSaveLocation, contextId, verseText, targetLanguageDetails?.id),
                  edgeWords: getEdgeWordsForCheck(projectSaveLocation, contextId, verseText, targetLanguageDetails?.id),
                };

                // eslint-disable-next-line no-await-in-loop
                await delay(1);
                pendingRequests.push(request);
                pendingForce = pendingForce || force;

                if (pendingRequests.length >= defaultsuggestionrequestspercall) {
                  flushPendingRequests();
                }
              } else {
                console.log(`generateSuggestionForSubgroup no glQuote`, check);
              }
            }
          }
        }
      }

      if (!generateSuggestionsRestartRef.current
        && isAiSuggestionsOn()) {
        flushPendingRequests(); // send the remainder
      }
      // console.log(`generateSuggestionForSubgroup added ${count} checks`);
    }

    if (generateSuggestionsRestartRef.current
      || !isAiSuggestionsOn()) {
      return;
    }

    if (!skipCurrentGroup) {
      await generateSuggestionForSubgroup(groupId);
    }

    if (!currentGroupOnly) {
      await generateSuggestionForSubgroup(null, groupId);
      await generateSuggestionForSubgroup(null, null, groupId);
    }
  }

  // Effect hook that runs once on component mount to:
  // 1. Load and apply correct scripture pane display settings
  // 2. Restart suggestion generation if settings were previously loaded
  // 3. Clean up by stopping suggestion generation and clearing pending requests on unmount
  useEffect(() => {
    // alignments may have changed in another tool since the group's alignment history was read
    selectionsData.alignmentGroupId = null;
    selectionsData.alignmentEntries = null;
    selectionsData.quoteIndex = null;

    settingsHelper.loadCorrectPaneSettings(
      setToolSettings,
      bibles,
      gatewayLanguageCode,
      currentPaneSettings
    );

    if (settingsForSuggestionsRef.current) { // if we already have loaded settings
      setTriggerGenerateSuggestionsStart(false);
      delay(100).then(() => {
        setTriggerGenerateSuggestionsStart(true);
      });
    }

    return () => {
      console.log('Container is closing');
      generateSuggestionsRestartRef.current = true;
      const suggestionsRequestQueue = suggestionsRequestQueueRef?.current;
      suggestionsRequestQueue.clearPendingRequests(false); // nothing on screen is waiting any more
    };

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Effect hook that triggers suggestion generation when requested.
  // Monitors `triggerGenerateSuggestionsStart` state to initiate or restart
  // the suggestion generation process for all groups in the checking tool.
  // If generation is already running, sets a restart flag to stop the current
  // process and begin a new one. Only proceeds if suggestions are enabled in settings.
  useEffect(() => {
    if (triggerGenerateSuggestionsStart) {
      if (!generateSuggestionsRunningRef.current) {
        if (isAiSuggestionsOn()) {
          const suggestionsRequestQueue = suggestionsRequestQueueRef?.current;
          suggestionsRequestQueue.clearPendingRequests();
          const currentGroupOnly = !settingsForSuggestionsRef.current.llmMaximizeRequests;
          generateSuggestionsForGroups(true, true, currentGroupOnly).then(() => { });
        }
      } else { // currently running, need to restart
        generateSuggestionsRestartRef.current = true;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triggerGenerateSuggestionsStart]);

  // Effect hook that clears verse edit mode when the check context changes.
  // Monitors changes to checkId, groupId, chapter, or verse and resets
  // the editVerseInScrPane state to null, ensuring the Expanded Scripture Pane
  // exits edit mode when navigating to a different check or verse.
  useEffect(() => {
    // if context changes, clear edit verse
    setEditVerseInScrPane(null);
  }, [checkId, groupId, chapter, verse]);

  // Effect hook that runs when the current groupId in contextId changes,
  // i.e. when the user navigates to a different check group.
  useEffect(() => {
    if (!groupId) {
      return;
    }

    console.log(`Container - groupId changed to ${groupId}`);
    setTriggerGenerateSuggestionsStart(false);
    delay(100).then(() => {
      setTriggerGenerateSuggestionsStart(true);
    });
  }, [groupId]);

  /**
   * Triggers edit mode for a verse in the Expanded Scripture Pane.
   * @param {string|number} verseRef - verse reference to edit
   */
  function editVerseInExpandedScripturePane(verseRef) {
    if (verseRef) {
      setEditVerseInScrPane(verseRef + '');
    }
  }

  /**
   * Clears edit mode when the Expanded Scripture Pane closes.
   * @param {boolean} shown - whether the pane is now shown
   */
  function onExpandedScripturePaneShow(shown) {
    if (!shown) {
      // when expanded scripture pane is closed, clear edit mode
      setEditVerseInScrPane(null);
    }
  }


  /**
   * Reads the alignment history of `groupId` into `selectionsData` when the
   * `llmUseAlignmentHistory` setting is on and it was not read yet for that group; clears it when
   * the setting is off (plans/alignment-history.md, Step 2).
   * @param {string} projectSaveLocation - path to the current project folder
   * @param {string} groupId_ - the group the history is for
   * @param {string} glOwnerStr - owner of the gateway-language bible
   */
  function updateAlignmentHistory(projectSaveLocation, groupId_, glOwnerStr) {
    if (!settingsForSuggestionsRef.current?.llmUseAlignmentHistory) {
      selectionsData.alignmentEntries = null;
      selectionsData.alignmentGroupId = null;
      selectionsData.quoteIndex = null;
      return;
    }

    if (toolName === TRANSLATION_NOTES) {
      // a tN group is a category (figs-metaphor), so the group's alignments would mix unrelated
      // quotes: tN looks up the check's own quote in every aligned verse instead
      selectionsData.alignmentEntries = null;
      selectionsData.alignmentGroupId = null;

      if (!selectionsData.quoteIndex && projectSaveLocation) {
        try {
          const loadOlBook = (projectsFolder, bookId) => loadOlBookForSuggestions(projectsFolder, bookId, olBooksCache);
          selectionsData.quoteIndex = fetchAlignmentQuoteIndex(projectSaveLocation, { loadOlBook });
        } catch (e) {
          console.warn('updateAlignmentHistory - alignment quote index not read', e);
          selectionsData.quoteIndex = {
            verses: [], runs: new Map(), renderings: new Map(),
          };
        }
      }
      return;
    }

    if (selectionsData.alignmentGroupId !== groupId_) {
      selectionsData.alignmentEntries = fetchAlignmentHistoryEntries(
        projectSaveLocation,
        glBibles,
        toolName,
        groupId_,
        gatewayLanguageCode,
        glOwnerStr,
        glBiblesCache,
        {
          olKeysForCheck: (contextId, bookId, projectsFolder) => getCheckOlKeys(contextId,
            loadOlBookForSuggestions(projectsFolder, bookId, olBooksCache)),
        },
      );
      selectionsData.alignmentGroupId = groupId_;
    }
  }

  /**
   * Reads the selection history of `groupId` from the projects into `selectionsData`: keyed by GL
   * phrase (`selections`) and by the original-language quote (`olSelections`, counted in the same
   * scan, also in books whose GL bible is missing).
   * @param {string} projectSaveLocation - path to the current project folder
   * @param {object} contextId - the check the history is read for
   * @param {string} groupId - the group the history is for
   * @param {string} glOwnerStr - owner of the gateway-language bible
   * @param {object} data - for logging
   */
  function loadSelectionHistory(projectSaveLocation, contextId, groupId, glOwnerStr, data) {
    const olSelections = newOlSelections();
    const targetLanguageId = manifest?.target_language?.id;

    selectionsData.selections = fetchPreviousSelectionData(
      projectSaveLocation,
      contextId,
      glBibles,
      tsvRelation,
      toolName,
      groupId,
      gatewayLanguageCode,
      glOwnerStr,
      data,
      glBiblesCache,
      {
        onBookChecks: (checks, bookId, projectsFolder) => countOlSelections(checks,
          loadOlBookForSuggestions(projectsFolder, bookId, olBooksCache), olSelections, targetLanguageId),
      },
    );
    selectionsData.olSelections = olSelections;
    selectionsData.quoteString = contextId?.quoteString || getQuoteAsString(contextId?.quote);
    selectionsData.groupId = groupId;
  }

  /**
   * The book of the original-language bible a check of the current project is in.
   * @param {string} projectSaveLocation - path to the current project folder
   * @param {object} checkContextId - the check
   * @returns {object|null} - keyed by chapter then verse; null when not found
   */
  function getOlBookForCheck(projectSaveLocation, checkContextId) {
    const bookId = checkContextId?.reference?.bookId;
    return projectSaveLocation && bookId ?
      loadOlBookForSuggestions(path.dirname(projectSaveLocation), bookId, olBooksCache) : null;
  }

  /**
   * A check's original-language words with their English glosses, which the AI prompt shows when
   * the check has no history (`buildTranslationOptionsPrompt`).
   * @param {string} projectSaveLocation - path to the current project folder
   * @param {object} checkContextId - the check
   * @returns {Array<object>|null} - null when the OL bible or the quote's words are not found
   */
  function getOlWordsForCheck(projectSaveLocation, checkContextId) {
    const olBook = getOlBookForCheck(projectSaveLocation, checkContextId);
    return olBook ? getCheckOlWordsWithGlosses(checkContextId, olBook,
      path.join(path.dirname(projectSaveLocation), '../resources'), olGlossCache) : null;
  }

  /**
   * The edge-word counts of the words of a check's verse, from the project's saved translationWords
   * selections in every group of the book except the check's own verse, for the edge-word option
   * that `LlmRequestQueue` adds (`addEdgeWordOption`; plans/combined-suggestion-quality.md, Step 2).
   * The project's selections are read once per project and book, and again after a selection is saved.
   * @param {string} projectSaveLocation - path to the current project folder
   * @param {object} checkContextId - the check
   * @param {string} verseText - the check's target verse text
   * @param {string} targetLanguageId
   * @returns {object|null} - null for other tools, or when nothing could be read
   */
  function getEdgeWordsForCheck(projectSaveLocation, checkContextId, verseText, targetLanguageId) {
    const bookId = checkContextId?.reference?.bookId;

    if (toolName !== TRANSLATION_WORDS || !projectSaveLocation || !bookId) {
      return null;
    }

    try {
      const cacheKey = `${projectSaveLocation}\u0000${bookId}`;

      if (edgeWordsCache.key !== cacheKey) {
        const entries = readProjectSelectionEntries(projectSaveLocation, toolName, bookId,
          contextId => getVerseText(targetBible, contextId, true)?.verseText);
        edgeWordsCache.counts = countEdgeWords(entries, targetLanguageId);
        edgeWordsCache.key = cacheKey;
      }
      return getEdgeWordsForVerse(edgeWordsCache.counts, verseText, checkContextId.reference, targetLanguageId);
    } catch (e) {
      console.warn(`getEdgeWordsForCheck - could not read the edge words`, e);
      return null;
    }
  }

  /**
   * What `getBestSelections` needs to place a suggestion on the right copy of its words when they
   * occur more than once in the verse (`placeSelectionsInVerse`; plans/repeated-words-placement.md):
   * where the check's original-language quote sits in its verse, and the target words the project's
   * own word alignment gives the quote, when the verse is aligned.
   * @param {string} projectSaveLocation - path to the current project folder
   * @param {object} checkContextId - the check
   * @param {string} verseText - the check's target verse text
   * @param {string} targetLanguageId
   * @returns {{olPlace: number|null, alignedSelections: Array<{text: string, occurrence: number}>|null}}
   */
  function getPlacementForCheck(projectSaveLocation, checkContextId, verseText, targetLanguageId) {
    const olBook = getOlBookForCheck(projectSaveLocation, checkContextId);
    let alignedSelections = null;

    try {
      const { bookId } = checkContextId?.reference || {};
      // read fresh each time: the translator may be aligning while checking
      const alignments = projectSaveLocation && bookId && verseText ?
        getVerseAlignments(projectSaveLocation, bookId, checkContextId.reference, {}) : null;

      alignedSelections = alignments ?
        getAlignedTargetWords(checkContextId, verseText, alignments, targetLanguageId)?.selections || null : null;
    } catch (e) {
      console.warn('getPlacementForCheck - alignment not read', e);
    }
    return {
      olPlace: olBook ? getCheckOlPlace(checkContextId, olBook) : null,
      olCount: olBook ? getCheckOlCount(checkContextId, olBook) : null,
      alignedSelections,
    };
  }

  /**
   * The history data sent with a check's suggestion request: a copy of `selectionsData` whose
   * `selections` also hold the group's alignment history, without the check's own verse. For
   * translationNotes with "Use word alignments" on, the alignment history is that of the check's
   * whole quote (`getQuoteAlignmentHistory`), and `quoteCalibration` has the selection history
   * without it, so `getBestSelections` scales the algorithm's confidences
   * (`calibrateQuoteConfidences`) before choosing between it and the AI.
   * @param {string} projectSaveLocation - path to the current project folder
   * @param {object} checkContextId - the check the request is for
   * @param {string} alignedGLText - the check's GL phrase
   * @returns {object}
   */
  function getSelectionsDataForCheck(projectSaveLocation, checkContextId, alignedGLText) {
    const {
      alignmentEntries, olSelections, quoteIndex, ...rest
    } = selectionsData;
    const projectName = getProjectName(projectSaveLocation);
    let selections = getSuggestionHistory(selectionsData.selections, alignmentEntries, projectName, checkContextId);
    let quoteCalibration;

    if (quoteIndex && toolName === TRANSLATION_NOTES) {
      selections = addQuoteAlignmentHistory(selections, getQuoteAlignmentHistory(quoteIndex, checkContextId,
        getOlBookForCheck(projectSaveLocation, checkContextId), {
          projectName,
          glPhrase: alignedGLText,
          glLanguageId: gatewayLanguageCode,
          targetLang: manifest?.target_language?.id,
        }));
      quoteCalibration = { selectionHistory: selectionsData.selections };
    }
    return {
      ...rest,
      ...(quoteCalibration ? { quoteCalibration } : {}),
      selections,
      olHistory: getOlHistoryForCheck(
        getSuggestionOlHistory(olSelections, alignmentEntries, getProjectName(projectSaveLocation), checkContextId),
        checkContextId, getOlBookForCheck(projectSaveLocation, checkContextId)),
    };
  }

  /**
   * Updates the cached previous-selection history when a check's selections change.
   * @param {object} data
   * @param {object} data.contextId - context of the changed check
   * @param {string} data.alignedGLText - aligned gateway-language text for the check
   * @param {Array} data.newSelections - selections after the change
   * @param {Array} data.oldSelections - selections before the change
   */
  function updateSelectionsData(data) {
    // the edge-word counts are read again with this selection
    edgeWordsCache.key = null;
    const alignedGLText = cleanGlQuote(data?.alignedGLText);
    const newSelections = data?.newSelections;
    const oldSelections = data?.oldSelections;
    const savedSelections = selectionsData?.selections;

    updatedPreviousSelectionsData(
      oldSelections,
      savedSelections,
      alignedGLText,
      newSelections,
      manifest?.target_language?.id,
      gatewayLanguageCode,
    );

    const olKeys = selectionsData.olSelections &&
      getCheckOlKeys(data?.contextId, getOlBookForCheck(tc?.projectSaveLocation, data?.contextId));

    if (olKeys) { // the keys are already lowercased, so no GL code
      updatedPreviousSelectionsData(oldSelections, selectionsData.olSelections.lemma, olKeys.lemma,
        newSelections, manifest?.target_language?.id);
      updatedPreviousSelectionsData(oldSelections, selectionsData.olSelections.form, olKeys.form,
        newSelections, manifest?.target_language?.id);
    }

    if (selectionsData.alignmentEntries) {
      // a saved selection wins over the check's alignment, which comes back if it is cleared
      updateAlignmentEntrySelection(selectionsData.alignmentEntries, getProjectName(tc?.projectSaveLocation),
        data?.contextId, newSelections);
    }

    if (settingsForSuggestionsRef.current?.suggestionsEnabled) {
      // only regenerate right away if using llm suggestions - algorithm suggestions are cheap to
      // recompute when needed
      if (settingsForSuggestionsRef.current.llmSuggestionsEnabled) {
        // force resuggest current group with new alignment data
        generateSuggestionsForGroups(true, true, true).then(() => {
          if (settingsForSuggestionsRef.current.llmMaximizeRequests) {
            // continue processing other groups
            generateSuggestionsForGroups(false, false, false, true).then(() => { });
          }
        });
      } else {
        // only AI suggestions are cached - drop this group's, since they were made from the old
        // selection history, so turning AI back on asks again
        const groupId = data?.contextId?.groupId;
        const suggestionsRequestQueue = suggestionsRequestQueueRef.current;

        if (groupId && suggestionsRequestQueue) {
          const prefix = generateGroupKeyPrefix(manifest?.target_language?.id, groupId);
          suggestionsRequestQueue.clearSuggestionsMemoryForKeyPrefix(prefix);
        }
      }
    }
  }

  /**
   * Saves checking settings to the tCore folder.
   * @param {object} data - settings data to save
   * @param {boolean} [noRestart=false] - whether to skip restarting suggestion generation after saving
   */
  function saveSettingsForChecking(data, noRestart = false) {
    const projectSaveLocation = tc?.projectSaveLocation;
    // const llmApiToken = data?.llmApiToken;

    // if (!llmApiToken) {
    //   console.warn(`saveSettingsForChecking llmApiToken is being cleared ${llmApiToken}`);
    // }

    saveSettingsForChecking_(projectSaveLocation, data);

    if (!isEqual(data, settingsForSuggestionsRef.current)) {
      const historyChanged = !!data?.llmUseAlignmentHistory !==
        !!settingsForSuggestionsRef.current?.llmUseAlignmentHistory;
      // save current settings
      settingsForSuggestionsRef.current = data;

      const suggestionsRequestQueue = suggestionsRequestQueueRef.current;

      if (historyChanged && suggestionsRequestQueue) {
        // the cached AI suggestions were made from the other history (plans/alignment-history.md)
        suggestionsRequestQueue.clearSuggestionsMemoryForKeyPrefix(
          generateLanguageKeyPrefix(manifest?.target_language?.id));
      }

      // only regenerate if using llm suggestions; the configure AI dialog saves with noRestart,
      // so a history change remakes the current group here
      if (data.llmSuggestionsEnabled && (!noRestart || historyChanged)) {
        // force resuggest current group
        generateSuggestionsForGroups(true, true, true).then(() => {
          if (settingsForSuggestionsRef.current.llmMaximizeRequests) {
            // continue processing other groups
            generateSuggestionsForGroups(false, true, false, true).then(() => { });
          }
        });
      }
    }
  }

  /**
   * Reads checking settings from the tCore folder.
   * @returns {object|null} - saved settings data or null if not found
   */
  function readSettingsForChecking() {
    const projectSaveLocation = tc?.projectSaveLocation;
    const data = readSettingsForChecking_(projectSaveLocation);

    // save settings  to state
    saveSettingsForChecking_(projectSaveLocation, data);

    if (!isEqual(data, settingsForSuggestionsRef.current)) {
      // save current settings
      settingsForSuggestionsRef.current = data;
    }
    setTriggerGenerateSuggestionsStart(true);

    return data || null;
  }

  /**
   * Queries the OpenAI-compatible to retrieve available models.
   * @param {object} options - query options
   * @param {string} options.baseUrl - base URL for the OpenAI-compatible
   * @returns {Promise<{models: Array|null, error: boolean}>} - object containing models array (or null on error) and error flag
   */
  // eslint-disable-next-line require-await
  async function getModelsForChecking(options) {
    return new Promise((resolve, reject) => {
      let error = false;
      let models = null;

      const suggestionsRequestQueue = suggestionsRequestQueueRef?.current;

      if (suggestionsRequestQueue) {
        suggestionsRequestQueue.requestPause(async () => {
          try {
            models = await queryAiAPIModels(options);
            console.log('getModelsForChecking models', models);
          } catch (e) {
            console.log('getModelsForChecking error', e);
            error = e.toString() || e;
          }

          const results = { models, error };
          console.log('getModelsForChecking results', results);
          resolve(results);
        });
      } else {
        reject();
      }
    });
  }

  /**
   * Sends a generic prompt to the configured AI server and returns the response text. Settings not
   * given in `data` come from the saved checking settings. The request waits for the suggestion queue
   * to pause (as {@link getModelsForChecking} does) so it doesn't compete with background suggestion
   * requests. Doesn't need AI suggestions to be enabled, only an AI server (URL or local server).
   * @param {object} data - prompt and AI options
   * @param {string} [data.prompt] - user message to send to the AI (needed unless `messages` is given)
   * @param {string} [data.systemPrompt] - system prompt; `queryAiAPI`'s default when missing
   * @param {Array<{role: string, content: string}>} [data.messages] - chat messages (e.g. worked examples
   *   as earlier turns, ending in a user message) sent in place of `prompt` and `systemPrompt`
   * @param {string} [data.currentModel] - AI model identifier
   * @param {string} [data.llmApiToken] - AI API token
   * @param {string} [data.llmQueryUrl] - base URL of the AI server
   * @param {boolean} [data.llmUseLocalServer] - true to use translationCore's local AI server
   * @param {number} [data.llmTemperature] - 0.0 to 1.0
   * @param {boolean} [data.llmEnableThinking] - true to have the AI reason before answering
   * @param {object} [data.llmExtraParams] - extra chat-completion request body fields
   * @param {number} [data.maxTokens] - maximum response tokens
   * @returns {Promise<{response: string|null, error: string|boolean, elapsedStr?: string, model?: string}>} -
   *   `response` is the AI's reply text; on failure it is null and `error` describes the problem
   */
  // eslint-disable-next-line require-await
  async function getAiResponse(data) {
    const saved = settingsForSuggestionsRef.current || {};
    const prompt = data?.prompt;
    const messages = Array.isArray(data?.messages) && data.messages.length ? data.messages : undefined;

    if (!prompt && !messages) {
      return { response: null, error: 'missing prompt' };
    }

    const llmUseLocalServer = !!(data?.llmUseLocalServer ?? saved.llmUseLocalServer);
    const llmQueryUrl = data?.llmQueryUrl ?? saved.llmQueryUrl;

    if (!usesAiServer({ llmQueryUrl, llmUseLocalServer })) {
      return { response: null, error: 'AI server not configured' };
    }

    const options = {
      apiToken: data?.llmApiToken ?? saved.llmApiToken,
      baseUrl: llmUseLocalServer ? undefined : llmQueryUrl,
      localServer: llmUseLocalServer || undefined,
      model: data?.currentModel ?? saved.currentModel,
      temperature: data?.llmTemperature ?? saved.llmTemperature,
      enable_thinking: !!(data?.llmEnableThinking ?? saved.llmEnableThinking),
      extraParams: data?.llmExtraParams ?? saved.llmExtraParams,
      systemPrompt: data?.systemPrompt,
      maxTokens: data?.maxTokens,
      messages,
    };

    // let queryAiAPI apply its defaults for anything not set
    Object.keys(options).forEach(key => options[key] === undefined && delete options[key]);

    const runQuery = async () => {
      try {
        // with messages, queryAiAPI sends them and uses `prompt` only if they are not valid
        const results = await queryAiAPI(prompt || '', options);
        return { ...results, error: false };
      } catch (e) {
        console.log('getAiResponse error', e);
        return { response: null, error: e?.toString() || true };
      }
    };

    const suggestionsRequestQueue = suggestionsRequestQueueRef?.current;

    if (!suggestionsRequestQueue) {
      return runQuery();
    }

    return new Promise(resolve => {
      suggestionsRequestQueue.requestPause(async () => {
        console.log('getAiResponse request', redactOptions({ prompt, ...options }));
        resolve(await runQuery());
      });
    });
  }

  /**
   * Enqueues a suggestion request to the LLM processing queue and returns a promise
   * that resolves with the suggestion results. The function waits for the LLM to
   * process the request and return the best selections based on the provided context.
   *
   * @param {object} request - The LLM request configuration object
   * @param {string} request.alignedGLText - Aligned gateway-language text to translate
   * @param {string} request.currentModel - Currently selected LLM model identifier
   * @param {string} request.gatewayLanguageCode - Gateway language code
   * @param {string} request.key - Unique key identifying this request
   * @param {boolean} request.force - force request of new suggestion
   * @param {string|null} request.llmQueryUrl - URL for LLM query endpoint (or null if disabled)
   * @param {number} request.llmTemperature - LLM temperature parameter (0.0 to 1.0)
   * @param {object} request.selectionsData - Previous selection history data
   * @param {object} request.targetLanguageDetails - Target language details, including `id`
   * @param {string} request.verseText - Target-language verse text
   * @returns {Promise<{error: string|boolean, bestSelections: Array, elapsedStr: string, model: string}>}
   *          Promise that resolves with an object containing error status, array of suggested
   *          selections, elapsed time string, and model identifier used for the suggestion
   */
  // eslint-disable-next-line require-await
  async function makeLlmRequestAndWaitForResponse(request) {
    return new Promise((resolve, reject) => {
      const suggestionsRequestQueue = suggestionsRequestQueueRef?.current;

      if (suggestionsRequestQueue) {
        console.log(`makeLlmRequestAndWaitForResponse request`, redactOptions(request));

        suggestionsRequestQueue.makeSuggestionRequest(
          request,
          data => { // callback function
            console.log(`makeLlmRequestAndWaitForResponse result`, data);
            resolve(data);
          },
          true,
          request.force,
        );
      } else {
        console.error(`makeLlmRequestAndWaitForResponse suggestionsRequestQueue not defined`);
        reject();
      }
    });
  }

  function generateKey(targetLanguageId, groupId, bookId, chapter, verse, checkId) {
    const key = `${generateGroupKeyPrefix(targetLanguageId, groupId)}${bookId}_${chapter}_${verse}_${checkId}`;
    return key;
  }

  /**
   * Generates the start shared by the suggestion cache keys of every check in a group
   * (see {@link generateKey}), ending in `_` so 'god' doesn't also match 'godly'.
   * @param {string} targetLanguageId - target language code
   * @param {string} groupId - check group id
   * @returns {string} - key prefix for the group
   */
  function generateGroupKeyPrefix(targetLanguageId, groupId) {
    return `${generateLanguageKeyPrefix(targetLanguageId)}${groupId}_`;
  }

  /**
   * Generates the start shared by the suggestion cache keys of every check of this tool, gateway
   * language and target language (see {@link generateKey}).
   * @param {string} targetLanguageId - target language code
   * @returns {string} - key prefix
   */
  function generateLanguageKeyPrefix(targetLanguageId) {
    return `${toolName}_${gatewayLanguageCode}_${targetLanguageId}_`;
  }

  /**
   * Computes auto-select suggestions for the current check, fetching and caching previous
   * selection history for the group the first time it's needed.
   * @param {object} data - suggestion request data
   * @param {object} data.contextId - context of the check being suggested for
   * @param {string} data.currentModel - currently selected LLM model identifier
   * @param {string} data.alignedGLText - aligned gateway-language quote to translate
   * @param {boolean} data.force - force request of new suggestion
   * @param {boolean} data.llmSuggestionsEnabled - whether LLM suggestions are enabled
   * @param {number} data.llmTemperature - 0.0 to 1.0
   * @param {object} [data.llmExtraParams] - extra chat-completion request body fields; when missing,
   *   `llmExtraParams` from the saved settings is used
   * @param {number} [data.algorithmCertainConfidence] - with AI suggestions, the algorithm's answer is
   *   used without asking the AI when its top option has at least this confidence; when missing,
   *   the saved setting is used (`getAlgorithmCertainConfidenceSetting`), else `ALGORITHM_CERTAIN_CONFIDENCE`
   * @param {string} data.llmQueryUrl - URL for LLM query endpoint
   * @param {boolean} [data.llmEnableThinking] - true to have the AI reason before answering; when missing,
   *   `llmEnableThinking` from the saved settings is used
   * @param {boolean} [data.llmUseLocalServer] - true to use translationCore's local AI server in place of
   *   `llmQueryUrl`; when missing, `llmUseLocalServer` from the saved settings is used
   * @param {object} data.targetLanguageDetails - target language details, including `id`
   * @param {string} data.verseText - target-language verse text
   * @returns {Promise<{error: string|boolean, bestSelections: Array, elapsedStr: string, model: string, contextId: object}>} -
   *   object containing error status, suggested selections array, elapsed time string, model used, and
   *   `data.contextId` so the caller can tell which check the result is for. On error only
   *   `{error: true, contextId}` is returned.
   */
  async function getSuggestions(data) {
    const projectSaveLocation = tc?.projectSaveLocation;
    const glOwnerStr = tc.gatewayLanguageOwner;

    const {
      alignedGLText: _alignedGLText,
      contextId,
      currentModel,
      force,
      llmApiToken,
      llmSuggestionsEnabled,
      llmTemperature,
      llmQueryUrl,
      targetLanguageDetails,
      verseText,
    } = data || {};
    // the caller (tc-ui-toolkit) may not know about extra params, so fall back to the saved settings
    const llmExtraParams = data?.llmExtraParams ?? settingsForSuggestionsRef.current?.llmExtraParams;
    const algorithmCertainConfidence = data?.algorithmCertainConfidence ??
      getAlgorithmCertainConfidenceSetting(settingsForSuggestionsRef.current);

    const alignedGLText = cleanQuote(_alignedGLText);
    const groupId = contextId?.groupId || '';
    const llmQueryUrl_ = llmSuggestionsEnabled ? llmQueryUrl : null;
    // an older tc-ui-toolkit doesn't pass llmEnableThinking, so fall back to the saved settings
    const llmEnableThinking = !!(data?.llmEnableThinking ?? settingsForSuggestionsRef.current?.llmEnableThinking);
    // an older tc-ui-toolkit doesn't pass llmUseLocalServer, so fall back to the saved settings
    const llmUseLocalServer_ = !!(llmSuggestionsEnabled &&
      (data?.llmUseLocalServer ?? settingsForSuggestionsRef.current?.llmUseLocalServer));

    if (selectionsData?.groupId !== groupId) {
      loadSelectionHistory(projectSaveLocation, contextId, groupId, glOwnerStr, data);
    }
    updateAlignmentHistory(projectSaveLocation, groupId, glOwnerStr);

    const reference = contextId?.reference;
    const {
      bookId, chapter, verse,
    } = reference || {};

    const targetLanguageId = targetLanguageDetails?.id;
    const checkId = contextId?.checkId;
    const key = generateKey(targetLanguageId, groupId, bookId, chapter, verse, checkId);
    // console.log(key);

    await delay(1);

    // saveAlignmentData(projectSaveLocation, __previousSelectionsCache, getSelectionsDataToSave());
    // await delay(1);

    const results = await makeLlmRequestAndWaitForResponse({
      algorithmCertainConfidence,
      apiToken: llmApiToken,
      alignedGLText,
      contextId,
      currentModel,
      force,
      gatewayLanguageCode,
      key,
      llmEnableThinking,
      llmExtraParams,
      llmQueryUrl: llmQueryUrl_,
      llmUseLocalServer: llmUseLocalServer_,
      llmTemperature,
      selectionsData: getSelectionsDataForCheck(projectSaveLocation, contextId, alignedGLText),
      olWords: getOlWordsForCheck(projectSaveLocation, contextId),
      placement: getPlacementForCheck(projectSaveLocation, contextId, verseText, targetLanguageDetails?.id),
      edgeWords: getEdgeWordsForCheck(projectSaveLocation, contextId, verseText, targetLanguageDetails?.id),
      targetLanguageDetails,
      verseText,
    });

    const {
      error,
      bestSelections,
      elapsedStr,
      model,
    } = results || {};

    if (!error) {
      console.log('getSuggestions metrics', {
        elapsedStr,
        model,
        suggestionsCount: bestSelections.length,
      });

      const _bestSuggestion = (bestSelections?.length && bestSelections[0]) || { selections: [] };
      const isSelectionCurrentlyEmpty = _bestSuggestion?.length === 0;

      if (!isSelectionCurrentlyEmpty) {
        // warn if selections don't exactly match verse
        for (const selection of _bestSuggestion.selections) {
          if (!verseText.includes(selection.text)) {
            console.log(`cannot find ${selection.text}`);
            const normalizedVerseText = normalizeForCompare(verseText);
            const normalizedSelection = normalizeForCompare(selection.text);

            if (!normalizedVerseText.includes(normalizedSelection)) {
              console.log(`cannot find ${selection.text}`);
            } else {
              if (normalizedVerseText !== verseText) {
                console.log(`not normalized verseText: ${verseText}`);
                compareUnicodeStrings(normalizedVerseText, verseText);
              }

              if (normalizedSelection !== selection.text) {
                console.log(`not normalized selection.text: ${selection.text}`);
                compareUnicodeStrings(normalizedSelection, selection.text);
              }
            }
          }
        }
      }
    } else {
      console.log('getSuggestions error', {});
      return { error: true, contextId };
    }

    return {
      ...results,
      contextId,
    };
  }

  return (
    <TcuiThemeProvider theme={theme}>
      <div style={styles.containerDiv}>
        <GroupMenuContainer
          tc={tc}
          translate={translate}
          gatewayLanguageQuote={gatewayLanguageQuote}
        />
        <div style={styles.centerDiv}>
          <div style={styles.scripturePaneDiv}>
            <ScripturePaneWrapper
              tc={tc}
              toolApi={toolApi}
              translate={translate}
              onExpandedScripturePaneShow={onExpandedScripturePaneShow}
              editVerseInScrPane={editVerseInScrPane}
            />
          </div>
          <CheckInfoCardWrapper
            tc={tc}
            translate={translate}
            showHelps={showHelps}
            toggleHelps={() => setShowHelps(!showHelps)}
          />
          <VerseCheckWrapper
            tc={tc}
            toolApi={toolApi}
            translate={translate}
            contextId={contextId}
            gatewayLanguageQuote={gatewayLanguageQuote}
            editVerseInScripturePane={editVerseInExpandedScripturePane}
            getSuggestions={data => getSuggestions(data)}
            updateSelectionsData={data => updateSelectionsData(data)}
            saveSettingsForChecking={data => saveSettingsForChecking(data)}
            readSettingsForChecking={() => readSettingsForChecking()}
            getModelsForChecking={options => getModelsForChecking(options)}
            getLocalServerStatus={getLocalAiServerStatus}
            getAiResponse={data => getAiResponse(data)}
            defaultAlgorithmCertainConfidence={ALGORITHM_CERTAIN_CONFIDENCE}
          />
        </div>
        <TranslationHelpsWrapper
          tc={tc}
          showHelps={showHelps}
          translate={translate}
          toggleHelps={() => setShowHelps(!showHelps)}
        />
      </div>
    </TcuiThemeProvider>
  );
}

Container.propTypes = {
  bibles: PropTypes.object.isRequired,
  contextId: PropTypes.object.isRequired,
  currentPaneSettings: PropTypes.array.isRequired,
  gatewayLanguageCode: PropTypes.string.isRequired,
  gatewayLanguageQuote: PropTypes.string.isRequired,
  glBibles: PropTypes.array.isRequired,
  manifest: PropTypes.object.isRequired,
  setToolSettings: PropTypes.func.isRequired,
  targetBible: PropTypes.object.isRequired,
  tc: PropTypes.object.isRequired,
  toolApi: PropTypes.object.isRequired,
  toolName: PropTypes.string.isRequired,
  translate: PropTypes.func.isRequired,
  tsvRelation: PropTypes.array.isRequired,
};

/**
 * Redux `mapStateToProps` for `Container`, deriving gateway-language quote/context/tool data
 * from the host `tc` state and this tool's own selectors.
 * @param {object} state - redux state
 * @param {object} ownProps - own props, including the host `tc` state
 * @returns {object} - props consumed by `Container`
 */
export const mapStateToProps = (state, ownProps) => {
  const gatewayLanguageCode = getGatewayLanguageCode(ownProps);
  const contextId = getContextId(state);
  const targetBible = getTargetBible(ownProps);
  const glBibles = getGatewayLanguageBibles(ownProps);
  const toolName = getCurrentToolName(ownProps);
  const tsvRelation = getThelpsManifestRelation(gatewayLanguageCode, toolName);
  const gatewayLanguageQuote = gatewayLanguageHelpers.getAlignedGLTextHelper(
    contextId,
    glBibles,
    gatewayLanguageCode,
    tsvRelation,
    true
  );
  const tc = getTcState(ownProps);
  const toolApi = getToolApi(ownProps);

  return {
    bibles: getBibles(ownProps),
    contextId,
    currentPaneSettings: getCurrentPaneSettings(ownProps),
    gatewayLanguageCode,
    gatewayLanguageQuote,
    glBibles,
    manifest: getProjectManifest(ownProps),
    setToolSettings: tc.setToolSettings,
    targetBible,
    tc,
    toolApi,
    toolName,
    translate: getTranslateState(ownProps),
    tsvRelation,
  };
};

export default connect(mapStateToProps)(Container);
