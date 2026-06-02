from fastapi import FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import List, Optional
import requests
import logging
import uvicorn

# Initialize logger for debugging and audit
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("aigc-liaison-service")

app = FastAPI(
    title="AIGC Portrait FaceSwap Liaison Agency API",
    description="Liaison service for proxying film-grade custom faceswap video generation tasks to the intermediate model server.",
    version="1.0.0"
)

# Enable CORS (Cross-Origin Resource Sharing) to allow calls from frontends hosted elsewhere
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Adjust as needed in real production environments
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Intermediate Platform URL Target Configuration
INTERMEDIATE_API_URL = "http://10.75.202.161:8204/aigc"
REQUEST_TIMEOUT_SECONDS = 20.0  # Safe network timeout window to prevent thread starvation

class VideoGenPayload(BaseModel):
    model_name: str = Field(default="seedance2", description="The video rendering model name of choice.")
    version: str = Field(default="v2.0", description="Specific model iteration/version selector.")
    prompt: str = Field(..., description="Semantic prompt instructions guiding local portrait refinement.")
    image_list: List[str] = Field(..., description="Reference facial images encoded as standard full URL paths or raw Base64 data.")

    model_config = {
        "json_schema_extra": {
            "example": {
                "model_name": "seedance2",
                "version": "v2.0",
                "prompt": "An elegant corporate business woman portrait",
                "image_list": [
                    "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=512"
                ]
            }
        }
    }

@app.get("/")
def read_root():
    """Welcome route returning service metadata and live health indicators."""
    return {
        "service": "AIGC Middle Platform Liaison Agency (FastAPI)",
        "status": "healthy",
        "proxying_to": INTERMEDIATE_API_URL,
        "supported_endpoints": ["/generate_video"]
    }

@app.post("/generate_video", status_code=status.HTTP_200_OK)
def handle_generate_video(payload: VideoGenPayload):
    """
    Primary Video Generation Proxy Endpoint.
    Receives incoming JSON payloads, translates schemas, and dispatches them to the target model hub.
    Handles network timeouts and transient errors safely.
    """
    # Structuring outgoing JSON body according to target intermediate platform expectations
    dispatch_body = {
        "model_name": payload.model_name,
        "version": payload.version,
        "prompt": payload.prompt,
        "image_list": payload.image_list
    }
    
    logger.info(f"Initiating proxy call to target backend at {INTERMEDIATE_API_URL}")
    logger.info(f"Model: {payload.model_name} | Version: {payload.version} | Reference Images Count: {len(payload.image_list)}")

    try:
        # Perform the actual forwarding requests to internal intermediate platform
        response = requests.post(
            INTERMEDIATE_API_URL,
            json=dispatch_body,
            headers={"Content-Type": "application/json"},
            timeout=REQUEST_TIMEOUT_SECONDS
        )

        # Raise an exception for bad status codes (4xx and 5xx) to trigger HTTP handler bounds
        response.raise_for_status()
        
        # Parse JSON returned by intermediate server
        target_response_data = response.json()
        logger.info("Successfully fetched response payload from intermediate model platform.")
        return target_response_data

    except requests.exceptions.Timeout as timeout_err:
        logger.error(f"Network timeout limit exceeded ({REQUEST_TIMEOUT_SECONDS}s) connecting to intermediate API: {timeout_err}")
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=f"Network request timed out while communicating with intermediate server {INTERMEDIATE_API_URL}."
        )

    except requests.exceptions.ConnectionError as conn_err:
        logger.error(f"Failed to establish connection to intermediate API address at {INTERMEDIATE_API_URL}: {conn_err}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not establish connection to the target private sector intermediate API server."
        )

    except requests.exceptions.HTTPError as http_err:
        status_code = response.status_code if 'response' in locals() else 500
        error_msg = response.text if 'response' in locals() else str(http_err)
        logger.error(f"Target intermediate platform responded with error status {status_code}: {error_msg}")
        
        raise HTTPException(
            status_code=status_code,
            detail=f"Intermediate server error: {error_msg}"
        )

    except Exception as general_err:
        logger.critical(f"Unexpected error encountered during proxy execution: {general_err}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Liaison Service general failure exception: {str(general_err)}"
        )

if __name__ == "__main__":
    # Standard startup script configuration for local/container dev execution
    logger.info("Starting FastAPI Liaison services on port 8000...")
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
