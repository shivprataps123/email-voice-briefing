// Background Service Worker for Email Voice Briefing Extension
// Version 2.0 - Complete Implementation

console.log('Email Voice Briefing - Background Service Worker v2.0')

// Listen for extension installation
chrome.runtime.onInstalled.addListener(() => {
  console.log('Email Voice Briefing Extension installed')
  
  // Initialize storage with default values
  chrome.storage.local.set({
    emailCount: 0,
    emails: [],
    lastSync: null,
    isAuthenticated: false,
    playbackRate: 1.0,
    autoMarkAsRead: false
  })
})

// Keep service worker alive
chrome.runtime.onStartup.addListener(() => {
  console.log('Extension startup')
})

// Listen for messages from popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('Background received message:', request)
  
  // Handle authentication
  if (request.action === 'authenticate') {
    console.log('Authenticating user...')
    authenticateUser()
      .then(token => {
        console.log('Authentication successful')
        sendResponse({ success: true, token })
      })
      .catch(error => {
        console.error('Authentication failed:', error)
        sendResponse({ success: false, error: error.message })
      })
    return true // Keep message channel open for async response
  }
  
  // Handle email fetching
  if (request.action === 'fetchEmails') {
    console.log('Fetching emails...')
    fetchGmailEmails()
      .then(emails => {
        console.log(`Successfully fetched ${emails.length} emails`)
        sendResponse({ success: true, emails })
      })
      .catch(error => {
        console.error('Email fetch failed:', error)
        sendResponse({ success: false, error: error.message })
      })
    return true
  }
  
  // Handle logout/clear authentication
  if (request.action === 'clearAuth') {
    console.log('Clearing authentication...')
    chrome.identity.getAuthToken({ interactive: false }, (token) => {
      if (token) {
        // Extract string token if it's an object
        const tokenString = typeof token === 'object' ? token.token : token
        chrome.identity.removeCachedAuthToken({ token: tokenString }, () => {
          chrome.storage.local.clear()
          console.log('Authentication cleared')
          sendResponse({ success: true })
        })
      } else {
        chrome.storage.local.clear()
        sendResponse({ success: true })
      }
    })
    return true
  }
  
  // Handle marking email as read (future feature)
  if (request.action === 'markAsRead') {
    markEmailAsRead(request.emailId)
      .then(() => sendResponse({ success: true }))
      .catch(error => sendResponse({ success: false, error: error.message }))
    return true
  }
  
  // Unknown action
  console.warn('Unknown action:', request.action)
  sendResponse({ success: false, error: 'Unknown action' })
})

/**
 * Authenticate user with Google OAuth
 */
async function authenticateUser() {
  try {
    console.log('Requesting Google OAuth token...')
    const tokenResponse = await chrome.identity.getAuthToken({ interactive: true })
    
    // Extract actual token string (Chrome may return object or string)
    const token = typeof tokenResponse === 'object' ? tokenResponse.token : tokenResponse
    
    console.log('Token received successfully')
    console.log('Token type:', typeof tokenResponse)
    
    // Save authentication state
    await chrome.storage.local.set({ isAuthenticated: true })
    
    return token
  } catch (error) {
    console.error('Authentication error:', error)
    throw error
  }
}

/**
 * Fetch emails from Gmail API
 */
async function fetchGmailEmails() {
  try {
    console.log('Step 1: Getting OAuth token...')
    
    // Get token (may be object or string)
    const tokenResponse = await chrome.identity.getAuthToken({ interactive: false })
    const token = typeof tokenResponse === 'object' ? tokenResponse.token : tokenResponse
    
    if (!token) {
      throw new Error('No valid token available. Please authenticate.')
    }
    
    console.log('Token obtained successfully')
    
    // Step 2: Fetch list of unread messages
    console.log('Step 2: Fetching unread messages list...')
    const listResponse = await fetch(
      'https://www.googleapis.com/gmail/v1/users/me/messages?maxResults=20&q=is:unread',
      {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      }
    )
    
    if (!listResponse.ok) {
      const errorText = await listResponse.text()
      console.error('Gmail API error:', errorText)
      throw new Error(`Gmail API error: ${listResponse.status}`)
    }
    
    const listData = await listResponse.json()
    console.log(`Found ${listData.messages?.length || 0} unread messages`)
    
    // If no messages, return empty array
    if (!listData.messages || listData.messages.length === 0) {
      console.log('No unread emails found')
      await chrome.storage.local.set({
        emailCount: 0,
        emails: [],
        lastSync: new Date().toISOString()
      })
      return []
    }
    
    // Step 3: Fetch details for each message (limit to 10 for performance)
    console.log('Step 3: Fetching email details...')
    const messagesToFetch = listData.messages.slice(0, 10)
    
    const emailPromises = messagesToFetch.map(async (message) => {
      try {
        const detailResponse = await fetch(
          `https://www.googleapis.com/gmail/v1/users/me/messages/${message.id}?format=full`,
          {
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json'
            }
          }
        )
        
        if (!detailResponse.ok) {
          console.error(`Failed to fetch message ${message.id}`)
          return null
        }
        
        return await detailResponse.json()
      } catch (error) {
        console.error(`Error fetching message ${message.id}:`, error)
        return null
      }
    })
    
    const emails = await Promise.all(emailPromises)
    const validEmails = emails.filter(email => email !== null)
    
    console.log(`Successfully fetched ${validEmails.length} email details`)
    
    // Step 4: Parse and format emails
    console.log('Step 4: Parsing email data...')
    const parsedEmails = validEmails.map(email => {
      const headers = email.payload.headers
      
      // Extract important headers
      const subject = headers.find(h => h.name.toLowerCase() === 'subject')?.value || 'No Subject'
      const from = headers.find(h => h.name.toLowerCase() === 'from')?.value || 'Unknown Sender'
      const date = headers.find(h => h.name.toLowerCase() === 'date')?.value || ''
      
      // Get email body snippet
      let snippet = email.snippet || ''
      
      // Clean up snippet (remove extra spaces, HTML entities, etc.)
      snippet = snippet
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim()
      
      return {
        id: email.id,
        subject: subject,
        from: from,
        date: date,
        snippet: snippet,
        threadId: email.threadId,
        labelIds: email.labelIds || []
      }
    })
    
    console.log('Parsed emails:', parsedEmails.length)
    
    // Step 5: Save to Chrome storage
    console.log('Step 5: Saving to storage...')
    await chrome.storage.local.set({
      emailCount: parsedEmails.length,
      emails: parsedEmails,
      lastSync: new Date().toISOString()
    })
    
    console.log('Email fetch complete!')
    return parsedEmails
    
  } catch (error) {
    console.error('Error in fetchGmailEmails:', error)
    
    // Check if it's an authentication error
    if (error.message?.includes('401') || error.message?.includes('auth')) {
      console.log('Authentication error - clearing cached token')
      // Clear the cached token and force re-authentication
      try {
        const tokenResponse = await chrome.identity.getAuthToken({ interactive: false })
        const token = typeof tokenResponse === 'object' ? tokenResponse.token : tokenResponse
        if (token) {
          await chrome.identity.removeCachedAuthToken({ token })
        }
      } catch (e) {
        console.error('Error clearing token:', e)
      }
    }
    
    throw error
  }
}

/**
 * Mark an email as read (future feature)
 */
async function markEmailAsRead(emailId) {
  try {
    const tokenResponse = await chrome.identity.getAuthToken({ interactive: false })
    const token = typeof tokenResponse === 'object' ? tokenResponse.token : tokenResponse
    
    const response = await fetch(
      `https://www.googleapis.com/gmail/v1/users/me/messages/${emailId}/modify`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          removeLabelIds: ['UNREAD']
        })
      }
    )
    
    if (!response.ok) {
      throw new Error(`Failed to mark email as read: ${response.status}`)
    }
    
    console.log(`Marked email ${emailId} as read`)
    return true
  } catch (error) {
    console.error('Error marking email as read:', error)
    throw error
  }
}

/**
 * Set up periodic email sync (runs every 15 minutes)
 */
chrome.alarms.create('syncEmails', { periodInMinutes: 15 })

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'syncEmails') {
    console.log('Periodic email sync triggered')
    
    // Check if user is authenticated before syncing
    chrome.storage.local.get(['isAuthenticated'], (result) => {
      if (result.isAuthenticated) {
        fetchGmailEmails()
          .then(emails => console.log(`Background sync: fetched ${emails.length} emails`))
          .catch(error => console.error('Background sync failed:', error))
      }
    })
  }
})

console.log('Background script fully initialized')
