let extractedData = null;

function formatBettingData(data) {
  if (!data || !data.players || data.players.length === 0) {
    return 'No betting data found';
  }

  let output = '';

  data.players.forEach((player, index) => {
    output += `${player.name}\n`;
    output += '─'.repeat(60) + '\n';

    player.bets.forEach(bet => {
      const betDisplay = `${bet.type} ${bet.threshold}`.padEnd(20);
      output += `  ${betDisplay} ${bet.odds.toFixed(2)}\n`;
    });

    if (index < data.players.length - 1) {
      output += '\n';
    }
  });

  return output;
}

document.addEventListener('DOMContentLoaded', () => {
  const extractBtn = document.getElementById('extractBtn');
  const copyBtn = document.getElementById('copyBtn');
  const output = document.getElementById('output');
  const status = document.getElementById('status');

  extractBtn.addEventListener('click', extractOdds);
  copyBtn.addEventListener('click', copyToClipboard);
});

async function extractOdds() {
  const extractBtn = document.getElementById('extractBtn');
  const copyBtn = document.getElementById('copyBtn');
  const output = document.getElementById('output');
  const status = document.getElementById('status');

  extractBtn.disabled = true;
  extractBtn.textContent = 'Extracting...';

  showStatus('Scrolling through page to load all content...', 'info');

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scrollToLoadAll,
    });

    await new Promise(resolve => setTimeout(resolve, 1000));

    showStatus('Extracting betting data...', 'info');

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractBettingData,
    });

    if (results && results[0] && results[0].result) {
      extractedData = results[0].result;

      if (extractedData.total_bets && extractedData.total_bets > 0) {
        output.textContent = formatBettingData(extractedData);
        copyBtn.disabled = false;
        showStatus(`Successfully extracted ${extractedData.total_bets} bets for ${extractedData.total_players} players!`, 'success');
      } else {
        output.textContent = 'No betting data found on this page';
        showStatus('No betting data found on this page', 'error');
      }
    } else {
      showStatus('Failed to extract data from page', 'error');
      output.textContent = '';
    }
  } catch (error) {
    showStatus('Error: ' + error.message, 'error');
    output.textContent = '';
    console.error('Extraction error:', error);
  } finally {
    extractBtn.disabled = false;
    extractBtn.textContent = 'Extract Odds';
  }
}

function scrollToLoadAll() {
  return new Promise((resolve) => {
    let totalHeight = 0;
    const distance = 500;
    const scrollDelay = 200;

    const timer = setInterval(() => {
      const scrollHeight = document.body.scrollHeight;
      window.scrollBy(0, distance);
      totalHeight += distance;

      if (totalHeight >= scrollHeight) {
        clearInterval(timer);
        window.scrollTo(0, 0);
        setTimeout(resolve, 500);
      }
    }, scrollDelay);
  });
}

function extractBettingData() {
  const allBets = [];
  const playerGroups = {};

  function isVisibleElement(element) {
    if (!element.offsetParent && element.offsetWidth === 0 && element.offsetHeight === 0) {
      return false;
    }
    const style = window.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function isValidOdds(odds) {
    return !isNaN(odds) && odds >= 1.01 && odds <= 50;
  }

  function getCleanText(element) {
    return element ? element.textContent.trim() : '';
  }

  function parseBet(text) {
    const patterns = [
      /^(Over|Under)\s+(\d+\.?\d*)\s+(\d+\.\d{2})$/i,
      /^(Over|Under)\s*(\d+\.?\d*)(\d+\.\d{2})$/i,
      /^(Over|Under)(\d+\.?\d*)\s*(\d+\.\d{2})$/i,
    ];

    for (let pattern of patterns) {
      const match = text.match(pattern);
      if (match) {
        const type = match[1].toLowerCase() === 'over' ? 'Over' : 'Under';
        const threshold = parseFloat(match[2]);
        const odds = parseFloat(match[3]);

        if (isValidOdds(odds) && !isNaN(threshold) && threshold > 0) {
          return { type, threshold, odds };
        }
      }
    }
    return null;
  }

  function findPlayerName(element) {
    let current = element;
    let depth = 0;

    while (current && depth < 25) {
      const parent = current.parentElement;
      if (!parent) break;

      const siblings = Array.from(parent.children);
      const index = siblings.indexOf(current);

      for (let i = index - 1; i >= 0; i--) {
        const sibling = siblings[i];
        const text = getCleanText(sibling);

        if (text && text.length > 0 && text.length < 30 &&
            !text.match(/\d+\.\d{2}/) &&
            !text.match(/^(Over|Under|Map|Total|Match|Headshots|Players)/i) &&
            text.match(/^[a-zA-Z0-9]+$/)) {
          return text;
        }

        const firstChild = sibling.firstElementChild;
        if (firstChild) {
          const childText = getCleanText(firstChild);
          if (childText && childText.length > 0 && childText.length < 30 &&
              !childText.match(/\d+\.\d{2}/) &&
              !childText.match(/^(Over|Under|Map|Total|Match|Headshots|Players)/i) &&
              childText.match(/^[a-zA-Z0-9]+$/)) {
            return childText;
          }
        }
      }

      const parentText = getCleanText(parent);
      if (parentText && parentText.length > 0 && parentText.length < 30 &&
          !parentText.match(/\d+\.\d{2}/) &&
          !parentText.match(/^(Over|Under|Map|Total|Match|Headshots|Players)/i) &&
          parentText.match(/^[a-zA-Z0-9]+$/)) {
        return parentText;
      }

      current = parent;
      depth++;
    }

    return null;
  }

  const allElements = document.querySelectorAll('*');

  allElements.forEach(element => {
    try {
      if (!isVisibleElement(element)) return;

      const text = getCleanText(element);
      if (!text || text.length > 100) return;

      const bet = parseBet(text);

      if (bet) {
        const playerName = findPlayerName(element);

        if (playerName) {
          const betKey = `${playerName}-${bet.type}-${bet.threshold}-${bet.odds}`;

          if (!playerGroups[betKey]) {
            if (!playerGroups[playerName]) {
              playerGroups[playerName] = [];
            }

            playerGroups[playerName].push({
              type: bet.type,
              threshold: bet.threshold,
              odds: bet.odds
            });

            allBets.push({
              player: playerName,
              type: bet.type,
              threshold: bet.threshold,
              odds: bet.odds
            });

            playerGroups[betKey] = true;
          }
        }
      }
    } catch (e) {
      console.error('Error processing element:', e);
    }
  });

  const players = [];
  const seenPlayers = new Set();

  const uniqueBets = allBets.filter(bet => {
    const key = `${bet.player}-${bet.type}-${bet.threshold}-${bet.odds}`;
    if (playerGroups[key + '_seen']) {
      return false;
    }
    playerGroups[key + '_seen'] = true;
    return true;
  });

  const groupedPlayers = {};
  uniqueBets.forEach(bet => {
    if (!groupedPlayers[bet.player]) {
      groupedPlayers[bet.player] = [];
    }
    groupedPlayers[bet.player].push({
      type: bet.type,
      threshold: bet.threshold,
      odds: bet.odds
    });
  });

  Object.keys(groupedPlayers).sort().forEach(playerName => {
    const bets = groupedPlayers[playerName].sort((a, b) => {
      if (a.threshold !== b.threshold) {
        return a.threshold - b.threshold;
      }
      return a.type === 'Over' ? -1 : 1;
    });

    players.push({
      name: playerName,
      bets: bets
    });
  });

  return {
    extracted_at: new Date().toISOString(),
    url: window.location.href,
    total_players: players.length,
    total_bets: uniqueBets.length,
    players: players
  };
}

function copyToClipboard() {
  const copyBtn = document.getElementById('copyBtn');
  const status = document.getElementById('status');

  if (!extractedData) {
    showStatus('No data to copy', 'error');
    return;
  }

  const formattedText = formatBettingData(extractedData);

  navigator.clipboard.writeText(formattedText).then(() => {
    const originalText = copyBtn.textContent;
    copyBtn.textContent = 'Copied!';
    showStatus('Betting data copied to clipboard!', 'success');

    setTimeout(() => {
      copyBtn.textContent = originalText;
    }, 2000);
  }).catch(err => {
    showStatus('Failed to copy: ' + err.message, 'error');
  });
}

function showStatus(message, type) {
  const status = document.getElementById('status');
  status.textContent = message;
  status.className = `status ${type}`;
}
